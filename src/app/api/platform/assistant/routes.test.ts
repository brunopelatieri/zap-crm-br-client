// Autorização de TODAS as rotas /api/platform/assistant/** (SPEC 091 §5.3):
// sem proprietário = o mesmo 404 genérico, e o service role nem é criado.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const requirePlatformOwner = vi.fn();
vi.mock('@/lib/platform/owner', () => ({
  requirePlatformOwner: () => requirePlatformOwner(),
  parseOwnerEmails: () => [],
}));

const supabaseAdmin = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => supabaseAdmin(),
}));
vi.mock('@/lib/whatsapp/encryption', () => ({
  encrypt: (v: string) => `enc:${v}`,
  decrypt: (v: string) => v.replace(/^enc:/, ''),
}));
vi.mock('@/lib/rate-limit', async (orig) => ({
  ...(await orig<typeof import('@/lib/rate-limit')>()),
  checkRateLimit: () => ({ success: true }),
}));

import { makeFakeDb } from '@/lib/platform/assistant/admin/test-support';

const UUID = '44444444-4444-4444-8444-444444444444';
const idParams = { params: Promise.resolve({ id: UUID }) };

type Handler = (req: Request, ctx?: unknown) => Promise<Response>;
interface RouteCase {
  label: string;
  load: () => Promise<Record<string, unknown>>;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  ctx?: unknown;
}

const ROUTES: RouteCase[] = [
  { label: '/', load: () => import('./route'), method: 'GET' },
  { label: '/', load: () => import('./route'), method: 'PATCH' },
  { label: '/test', load: () => import('./test/route'), method: 'POST' },
  { label: '/prompt', load: () => import('./prompt/route'), method: 'PUT' },
  {
    label: '/prompt-versions',
    load: () => import('./prompt-versions/route'),
    method: 'GET',
  },
  {
    label: '/prompt-versions/[id]/restore',
    load: () => import('./prompt-versions/[id]/restore/route'),
    method: 'POST',
    ctx: idParams,
  },
  { label: '/tools', load: () => import('./tools/route'), method: 'GET' },
  { label: '/tools', load: () => import('./tools/route'), method: 'PATCH' },
  { label: '/threads', load: () => import('./threads/route'), method: 'GET' },
  {
    label: '/threads/[id]',
    load: () => import('./threads/[id]/route'),
    method: 'GET',
    ctx: idParams,
  },
  { label: '/usage', load: () => import('./usage/route'), method: 'GET' },
  { label: '/quality', load: () => import('./quality/route'), method: 'GET' },
  {
    label: '/quality/export',
    load: () => import('./quality/export/route'),
    method: 'GET',
  },
  {
    label: '/threads/[id]/messages/[messageId]/review',
    load: () => import('./threads/[id]/messages/[messageId]/review/route'),
    method: 'PUT',
    ctx: { params: Promise.resolve({ id: UUID, messageId: UUID }) },
  },
  {
    label: '/eval/run',
    load: () => import('./eval/run/route'),
    method: 'POST',
  },
  {
    label: '/escalations',
    load: () => import('./escalations/route'),
    method: 'GET',
  },
  {
    label: '/escalations/[id]',
    load: () => import('./escalations/[id]/route'),
    method: 'PATCH',
    ctx: idParams,
  },
  {
    label: '/knowledge/documents',
    load: () => import('./knowledge/documents/route'),
    method: 'GET',
  },
  {
    label: '/knowledge/documents',
    load: () => import('./knowledge/documents/route'),
    method: 'POST',
  },
  {
    label: '/knowledge/documents/upload',
    load: () => import('./knowledge/documents/upload/route'),
    method: 'POST',
  },
  {
    label: '/knowledge/documents/reindex',
    load: () => import('./knowledge/documents/reindex/route'),
    method: 'POST',
  },
  {
    label: '/knowledge/documents/[id]',
    load: () => import('./knowledge/documents/[id]/route'),
    method: 'GET',
    ctx: idParams,
  },
  {
    label: '/knowledge/documents/[id]',
    load: () => import('./knowledge/documents/[id]/route'),
    method: 'PATCH',
    ctx: idParams,
  },
  {
    label: '/knowledge/documents/[id]',
    load: () => import('./knowledge/documents/[id]/route'),
    method: 'DELETE',
    ctx: idParams,
  },
  {
    label: '/knowledge/documents/[id]/reindex',
    load: () => import('./knowledge/documents/[id]/reindex/route'),
    method: 'POST',
    ctx: idParams,
  },
  {
    label: '/knowledge/search',
    load: () => import('./knowledge/search/route'),
    method: 'POST',
  },
];

function request(method: string): Request {
  return new Request('http://localhost/api/platform/assistant/x', {
    method,
    body: method === 'GET' || method === 'DELETE' ? undefined : '{}',
    headers: { 'content-type': 'application/json', 'content-length': '2' },
  });
}

beforeEach(() => {
  requirePlatformOwner.mockReset();
  supabaseAdmin.mockReset();
});

describe.each(ROUTES)('$method $label', (route) => {
  it('sem proprietário (sem sessão, sem lista, e-mail não confirmado) = 404 e nenhum service role', async () => {
    requirePlatformOwner.mockRejectedValue(new Error('No valid session'));
    const mod = await route.load();
    const handler = mod[route.method] as Handler;
    expect(typeof handler).toBe('function');
    const res = await handler(request(route.method), route.ctx);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
    expect(supabaseAdmin).not.toHaveBeenCalled();
  });
});

describe('cobertura: nenhuma rota fica de fora', () => {
  function routeFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return routeFiles(full);
      return name === 'route.ts' ? [full] : [];
    });
  }
  const root = __dirname;

  it('todo route.ts da pasta está na lista acima', () => {
    const covered = new Set(ROUTES.map((r) => r.label.replace(/^\/$/, '')));
    for (const file of routeFiles(root)) {
      const rel = file
        .slice(root.length)
        .replace(/\\/g, '/')
        .replace(/\/route\.ts$/, '');
      expect(covered.has(rel), `rota sem teste de autorização: ${rel}`).toBe(
        true
      );
    }
  });

  it('toda rota passa por withAssistantAdmin e nunca cria o service role sozinha (exceto via ele)', () => {
    for (const file of routeFiles(root)) {
      const src = readFileSync(file, 'utf8');
      expect(src, file).toContain('withAssistantAdmin');
      expect(src, file).not.toContain('supabaseAdmin');
      expect(src, file).not.toContain('@/lib/supabase/admin');
    }
  });
});

describe('com proprietário', () => {
  it('GET / devolve o estado mascarado, sem chave nem texto cifrado, e só depois cria o service role', async () => {
    requirePlatformOwner.mockResolvedValue({
      email: 'dono@zap.com',
      userId: 'u1',
    });
    const fake = makeFakeDb(() => ({
      data: {
        provider: 'openrouter',
        model: 'm',
        api_key: 'enc:sk-SEGREDO-DO-CHAT',
        embeddings_provider: 'openai',
        embeddings_api_key: 'enc:sk-SEGREDO-EMB',
        system_prompt: 'prompt do produto',
        is_active: true,
        daily_token_budget: 1000,
        provider_options: {},
        updated_at: 't',
      },
    }));
    supabaseAdmin.mockReturnValue(fake.db);
    const { GET } = await import('./route');
    const res = await GET();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('SEGREDO');
    expect(text).not.toContain('enc:');
    const body = JSON.parse(text);
    expect(body.state).toMatchObject({
      hasKey: true,
      hasEmbeddingsKey: true,
      systemPrompt: 'prompt do produto',
    });
    expect(requirePlatformOwner.mock.invocationCallOrder[0]).toBeLessThan(
      supabaseAdmin.mock.invocationCallOrder[0]
    );
  });

  // O caminho do interruptor da aba Configuração (SPEC 093 E-19).
  it('PATCH { features } grava só a chave pedida e devolve o estado com ela', async () => {
    requirePlatformOwner.mockResolvedValue({
      email: 'dono@zap.com',
      userId: 'u1',
    });
    let row: Record<string, unknown> = {
      provider: 'openrouter',
      model: 'm',
      api_key: 'enc:sk-X',
      features: { markdown: true },
    };
    const fake = makeFakeDb((op) => {
      if (op.table !== 'platform_assistant_config') return { data: null };
      if (op.op === 'upsert') row = { ...row, ...(op.payload as object) };
      return { data: row };
    });
    supabaseAdmin.mockReturnValue(fake.db);
    const { GET, PATCH } = await import('./route');

    const before = await (await GET()).json();
    expect(before.state.features.streaming).toBe(false);

    for (const streaming of [true, false]) {
      const res = await PATCH(
        new Request('http://localhost/x', {
          method: 'PATCH',
          body: JSON.stringify({ features: { streaming } }),
        })
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.state.features).toMatchObject({ streaming, markdown: true });
    }
  });

  it('PATCH com corpo inválido = 400 em inglês; mensagem não ecoa a chave', async () => {
    requirePlatformOwner.mockResolvedValue({
      email: 'dono@zap.com',
      userId: 'u1',
    });
    supabaseAdmin.mockReturnValue(makeFakeDb().db);
    const { PATCH } = await import('./route');
    const res = await PATCH(
      new Request('http://localhost/x', {
        method: 'PATCH',
        body: JSON.stringify({ api_key: 'sk-X', campo_estranho: 1 }),
      })
    );
    expect(res.status).toBe(400);
    expect(JSON.stringify(await res.json())).not.toContain('sk-X');
  });
});
