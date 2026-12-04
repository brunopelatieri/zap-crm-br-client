import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 F3: exemplos do agente pela API, com DUAS contas num banco em
// memória que aplica os filtros (service_role, como na v1). Mockados: a
// chave de embeddings, o provedor de embeddings e a atividade.

const h = vi.hoisted(() => ({
  embeddings: vi.fn(),
  embedTexts: vi.fn(),
  activity: vi.fn<(...a: unknown[]) => Promise<void>>(async () => {}),
}));

vi.mock('./config', () => ({ loadEmbeddingsTarget: h.embeddings }));
vi.mock('./embeddings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./embeddings')>()),
  embedTexts: h.embedTexts,
}));
vi.mock('@/lib/activity/record', () => ({ recordActivity: h.activity }));

import { tuningDb, type Row } from './tuning/test-db';
import { EXAMPLES_MAX_CANDIDATES } from './tuning/types';
import {
  createExample,
  deleteAgentExample,
  listExamplesPage,
  parseExampleCreate,
  parseExampleFilters,
  parseExamplePatch,
  updateAgentExample,
} from './examples-service';
import type { ServiceCtx } from '@/lib/service/types';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const EX_A = 'aaaaaaaa-3333-4000-8000-000000000001';
const EX_B = 'bbbbbbbb-3333-4000-8000-000000000002';

const ex = (id: string, accountId: string, over: Row = {}): Row => ({
  id,
  account_id: accountId,
  customer_message: `message ${id}`,
  ideal_response: `reply ${id}`,
  ai_draft: null,
  tags: [],
  status: 'candidate',
  source: 'draft_edit',
  conversation_id: null,
  embedding: null,
  embedding_model: null,
  created_at: '2026-11-01T10:00:00Z',
  updated_at: '2026-11-01T10:00:00Z',
  reviewed_at: null,
  ...over,
});

const ctx = (db: ServiceCtx['db'], accountId = A): ServiceCtx => ({
  db,
  accountId,
  actor: {
    kind: 'api',
    apiKeyId: 'key-1',
    apiKeyName: 'Zapier',
    auditUserId: 'owner-a',
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  h.embeddings.mockResolvedValue({
    target: { provider: 'openrouter', apiKey: 'k' },
    corrupt: false,
  });
  h.embedTexts.mockResolvedValue([[0.1, 0.2]]);
});

describe('parse', () => {
  it('create refuses status (always a candidate) and unknown fields', () => {
    expect(() =>
      parseExampleCreate({
        customer_message: 'a',
        ideal_response: 'b',
        status: 'approved',
      })
    ).toThrow(/candidates/);
    expect(() =>
      parseExampleCreate({ customer_message: 'a', ideal_response: 'b', x: 1 })
    ).toThrow(/not a known field/);
    expect(() => parseExampleCreate({ customer_message: 'a' })).toThrow(
      /ideal_response/
    );
  });

  it('patch and filters validate the enums', () => {
    expect(() => parseExamplePatch({ status: 'live' })).toThrow(/status/);
    expect(() => parseExamplePatch({})).toThrow(/Nothing to update/);
    expect(() =>
      parseExampleFilters(new URL('https://x/y?status=nope'))
    ).toThrow(/status/);
    expect(
      parseExampleFilters(new URL('https://x/y?status=approved&source=manual'))
    ).toEqual({ status: 'approved', source: 'manual' });
  });
});

describe('listExamplesPage', () => {
  it('only the account examples, filtered', async () => {
    const { db } = tuningDb({
      ai_examples: [
        ex(EX_A, A),
        ex('aaaaaaaa-3333-4000-8000-000000000009', A, { status: 'approved' }),
        ex(EX_B, B),
      ],
    });
    const all = await listExamplesPage(ctx(db), { limit: 10, cursor: null });
    expect(all.items.map((e) => e.id).sort()).toEqual(
      [EX_A, 'aaaaaaaa-3333-4000-8000-000000000009'].sort()
    );
    const cands = await listExamplesPage(ctx(db), {
      limit: 10,
      cursor: null,
      status: 'candidate',
    });
    expect(cands.items.map((e) => e.id)).toEqual([EX_A]);
    expect(cands.items[0]).toMatchObject({
      customer_message: `message ${EX_A}`,
      embedded: false,
    });
  });
});

describe('createExample', () => {
  it('stores a masked CANDIDATE, not embedded, author = account owner', async () => {
    const { db, tables } = tuningDb({ ai_examples: [] });
    const out = await createExample(ctx(db), {
      customer_message: 'meu zap é (11) 98765-4321',
      ideal_response: 'Oi! Escreva para ana@loja.com.br',
      tags: ['vendas'],
    });
    expect(out.status).toBe('candidate');
    expect(out.embedded).toBe(false);
    expect(out.customer_message).not.toContain('98765');
    expect(out.ideal_response).not.toContain('ana@loja');
    expect(tables.ai_examples[0]).toMatchObject({
      account_id: A,
      source: 'manual',
      created_by: 'owner-a',
      reviewed_by: null,
      embedding: null,
    });
    expect(h.embedTexts).not.toHaveBeenCalled();
    const entry = h.activity.mock.calls[0][1] as Record<string, unknown>;
    expect(entry).toMatchObject({
      action: 'ai.example_created',
      resourceType: 'ai',
      metadata: { status: 'candidate' },
    });
    expect(JSON.stringify(entry)).not.toContain('Escreva');
  });

  it('candidate cap → 409 invalid_state', async () => {
    const rows = Array.from({ length: EXAMPLES_MAX_CANDIDATES }, (_, i) =>
      ex(`c-${i}`, A)
    );
    const { db } = tuningDb({ ai_examples: rows });
    await expect(
      createExample(ctx(db), { customer_message: 'a', ideal_response: 'b' })
    ).rejects.toMatchObject({ code: 'invalid_state', status: 409 });
  });
});

describe('updateAgentExample / deleteAgentExample', () => {
  it('approving embeds and records the status change', async () => {
    const { db, tables } = tuningDb({ ai_examples: [ex(EX_A, A)] });
    const out = await updateAgentExample(ctx(db), {
      id: EX_A,
      patch: { status: 'approved' },
    });
    expect(out.status).toBe('approved');
    expect(out.embedded).toBe(true);
    expect(tables.ai_examples[0].reviewed_by).toBe('owner-a');
    expect(h.activity.mock.calls[0][1]).toMatchObject({
      action: 'ai.example_updated',
      metadata: {
        fields: ['status'],
        from_status: 'candidate',
        status: 'approved',
      },
    });
  });

  it('another account example → 404 on edit and delete; its row stays', async () => {
    const { db, tables } = tuningDb({
      ai_examples: [ex(EX_A, A), ex(EX_B, B)],
    });
    await expect(
      updateAgentExample(ctx(db), { id: EX_B, patch: { status: 'approved' } })
    ).rejects.toMatchObject({ code: 'not_found', status: 404 });
    await expect(
      deleteAgentExample(ctx(db), { id: EX_B })
    ).rejects.toMatchObject({ code: 'not_found', status: 404 });
    expect(tables.ai_examples.find((r) => r.id === EX_B)).toMatchObject({
      status: 'candidate',
    });
    expect(await deleteAgentExample(ctx(db), { id: EX_A })).toEqual({
      id: EX_A,
      deleted: true,
    });
    expect(h.activity).toHaveBeenCalledTimes(1);
    expect(h.activity.mock.calls[0][1]).toMatchObject({
      action: 'ai.example_deleted',
      resourceId: EX_A,
    });
  });
});
