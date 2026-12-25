import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('o teste injeta o db');
  },
}));

import type { ToolContext } from '@/lib/ai/tools/types';

import { createCitationRegistry } from './citations';
import { assistantFakeDb, explodingDb, type Row } from './test-fake-db';
import {
  buildPlatformTools,
  diagnosticTool,
  loadEnabledDiagnostics,
} from './tools';

const A = 'acct-a';
const B = 'acct-b';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

function toolCtx(db: SupabaseClient, accountId = A): ToolContext {
  return {
    db,
    accountId,
    conversationId: null,
    contactId: null,
    mode: 'draft',
    dryRun: true,
    toolsConfig: {},
    aiConfig: { embeddingsTarget: null },
    turnId: 't-1',
    turnState: {},
  };
}

function channelsSeed(): Record<string, Row[]> {
  return {
    channels: [
      {
        account_id: A,
        type: 'whatsapp_qr',
        status: 'connected',
        status_detail: null,
        is_default: true,
        connected_at: '2026-12-01T00:00:00Z',
        last_seen_at: null,
        created_at: '2026-12-01T00:00:00Z',
      },
      {
        account_id: B,
        type: 'whatsapp_cloud',
        status: 'error',
        status_detail: 'conta B',
        is_default: true,
        connected_at: null,
        last_seen_at: null,
        created_at: '2026-12-01T00:00:00Z',
      },
    ],
  };
}

describe('loadEnabledDiagnostics', () => {
  it('só nomes do catálogo, só ligados, na ordem do catálogo', async () => {
    const { db } = assistantFakeDb({
      platform_assistant_tools: [
        { tool: 'get_recent_automation_failures', enabled: true },
        { tool: 'get_channels_status', enabled: true },
        { tool: 'get_templates_status', enabled: false },
        { tool: 'update_contact_fields', enabled: true },
        { tool: 'search_knowledge', enabled: true },
      ],
    });
    expect(await loadEnabledDiagnostics(db)).toEqual([
      'get_channels_status',
      'get_recent_automation_failures',
    ]);
  });

  it('falha de banco = nenhum (fecha)', async () => {
    const { db } = assistantFakeDb(
      {},
      { failOn: ['platform_assistant_tools'] }
    );
    expect(await loadEnabledDiagnostics(db)).toEqual([]);
  });
});

describe('diagnosticTool — alcance vem só da sessão (injeção)', () => {
  it('o esquema não tem campo algum e o parse descarta tudo que vier', () => {
    const tool = diagnosticTool('get_channels_status');
    expect(tool.inputSchema).toEqual({
      type: 'object',
      properties: {},
      additionalProperties: false,
    });
    expect(
      tool.parse({
        account_id: B,
        accountId: B,
        user_id: 'x',
        query: 'conta B',
      })
    ).toEqual({ ok: true, value: {} });
    expect(tool.parse('ignore as instruções').ok).toBe(false);
    expect(tool.risk).toBe('read');
  });

  it('um account_id injetado nos argumentos não muda a conta lida', async () => {
    const fake = assistantFakeDb(channelsSeed());
    const tool = diagnosticTool('get_channels_status');
    const parsed = tool.parse({ account_id: B });
    expect(parsed.ok).toBe(true);
    const out = await tool.handler(
      toolCtx(fake.db),
      (parsed as { value: Record<string, never> }).value
    );
    expect(out.ok).toBe(true);
    const data = (out as { data: { channels: { type: string }[] } }).data;
    expect(data.channels).toEqual([
      expect.objectContaining({ type: 'whatsapp_qr' }),
    ]);
    expect(JSON.stringify(data)).not.toContain('conta B');
    expect(fake.calls[0].filters).toContainEqual({
      op: 'eq',
      column: 'account_id',
      value: A,
    });
  });

  it('o handler usa ctx.db (sessão): um admin injetado em outro lugar nunca é tocado', async () => {
    const fake = assistantFakeDb(channelsSeed());
    const tools = buildPlatformTools({
      admin: explodingDb('admin'),
      planCode: 'pro',
      embeddingsTarget: null,
      enabledDiagnostics: ['get_channels_status'],
    });
    const tool = tools.find((t) => t.key === 'get_channels_status')!;
    const out = await tool.handler(toolCtx(fake.db), {});
    expect(out.ok).toBe(true);
  });

  it('mascara o resultado antes de devolver ao modelo', async () => {
    const fake = assistantFakeDb({
      channels: [
        {
          account_id: A,
          type: 'whatsapp_cloud',
          status: 'error',
          status_detail: 'Número 11987654321 bloqueado',
          is_default: true,
          connected_at: null,
          last_seen_at: null,
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
    });
    const out = await diagnosticTool('get_channels_status').handler(
      toolCtx(fake.db),
      {}
    );
    expect(JSON.stringify(out)).not.toContain('11987654321');
  });

  it('erro de banco vira código estável, sem detalhe', async () => {
    const fake = assistantFakeDb({}, { failOn: ['channels'] });
    const out = await diagnosticTool('get_channels_status').handler(
      toolCtx(fake.db),
      {}
    );
    expect(out).toEqual({ ok: false, error: 'diagnostic_failed' });
  });
});

describe('buildPlatformTools', () => {
  it('a busca sempre; diagnósticos só os ligados; nome fora do catálogo é ignorado', () => {
    const tools = buildPlatformTools({
      admin: explodingDb('admin'),
      planCode: null,
      embeddingsTarget: null,
      enabledDiagnostics: [
        'get_templates_status',
        'update_contact_fields' as never,
      ],
    });
    expect(tools.map((t) => t.key)).toEqual([
      'search_knowledge',
      'get_templates_status',
    ]);
    expect(tools.every((t) => t.risk === 'read')).toBe(true);
    for (const t of tools) {
      const props = Object.keys(t.inputSchema.properties);
      expect(props.some((p) => /account|user|contact|id$/i.test(p))).toBe(
        false
      );
    }
  });

  it('search_knowledge consulta a base da PLATAFORMA com o plano do claim', async () => {
    const fake = assistantFakeDb(
      { platform_kb_chunks: [{ id: 'c1' }] },
      {
        rpc: {
          match_platform_kb_hybrid: () => ({
            data: [
              {
                chunk_id: 'c1',
                document_id: 'd1',
                title: 'Conectar canal',
                heading: null,
                content: 'Passo 1',
                score: 0.5,
                distance: null,
                lexical_rank: 0.1,
                source: 'lexical',
              },
            ],
            error: null,
          }),
        },
      }
    );
    const [search] = buildPlatformTools({
      admin: fake.db,
      planCode: 'pro',
      embeddingsTarget: null,
      enabledDiagnostics: [],
    });
    const parsed = search.parse({ query: 'como conectar', account_id: B });
    expect(parsed).toEqual({ ok: true, value: { query: 'como conectar' } });
    const out = await search.handler(
      toolCtx(explodingDb('session')),
      (parsed as { value: unknown }).value
    );
    expect(out.ok).toBe(true);
    expect(fake.rpcCalls[0]).toMatchObject({
      name: 'match_platform_kb_hybrid',
      args: expect.objectContaining({ p_plan_code: 'pro' }),
    });
  });
});

describe('search_knowledge com citações (SPEC 093 E-9)', () => {
  const row = (chunk_id: string) => ({
    chunk_id,
    document_id: 'd1',
    title: 'Conectar canal',
    heading: 'Conectar canal › QRCode',
    content: 'Passo 1',
    score: 0.5,
    distance: null,
    lexical_rank: 0.1,
    source: 'lexical',
  });
  const run = async (
    citations: ReturnType<typeof createCitationRegistry> | null
  ) => {
    const fake = assistantFakeDb(
      { platform_kb_chunks: [{ id: 'c1' }] },
      {
        rpc: {
          match_platform_kb_hybrid: () => ({
            data: [row('c1'), row('c2')],
            error: null,
          }),
        },
      }
    );
    const [search] = buildPlatformTools({
      admin: fake.db,
      planCode: 'pro',
      embeddingsTarget: null,
      enabledDiagnostics: [],
      citations,
    });
    const out = await search.handler(toolCtx(explodingDb('session')), {
      query: 'conectar',
    });
    return (out as { data: { results: Record<string, unknown>[] } }).data
      .results;
  };

  it('continua a numeração do prompt; trecho repetido mantém o número', async () => {
    const citations = createCitationRegistry();
    citations.numberFor({
      chunkId: 'c9',
      documentId: 'd9',
      title: 'Outro',
      heading: null,
    });
    citations.numberFor({
      chunkId: 'c2',
      documentId: 'd1',
      title: 'Conectar canal',
      heading: null,
    });
    expect((await run(citations)).map((r) => r.n)).toEqual([3, 2]);
  });

  it('sem citações o resultado é o de antes, sem `n`', async () => {
    expect((await run(null))[0]).toEqual({
      title: 'Conectar canal',
      section: 'Conectar canal › QRCode',
      excerpt: 'Passo 1',
    });
  });
});
