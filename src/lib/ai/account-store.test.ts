import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ embedTexts: vi.fn() }));
vi.mock('./embeddings', () => ({
  EMBEDDINGS_PROVIDER_CONFIG: {
    openai: { model: 'text-embedding-3-small' },
    openrouter: { model: 'openai/text-embedding-3-small' },
  },
  embedTexts: h.embedTexts,
  toVectorLiteral: (v: number[]) => `[${v.join(',')}]`,
}));

import {
  ACCOUNT_KNOWLEDGE_CHUNKS_TABLE,
  ACCOUNT_KNOWLEDGE_RPC,
  accountKnowledgeStore,
} from './account-store';
import { makeStoreDb, touched } from './store-test-db';

// O comportamento completo da base de conta é fixado por `knowledge.test.ts`
// (inalterado desde a SPEC 089). Aqui só o que a SPEC 091 acrescenta: o
// escopo declarado e o isolamento em relação à base da plataforma.

const T = { provider: 'openai' as const, apiKey: 'sk' };

beforeEach(() => {
  h.embedTexts.mockReset();
  h.embedTexts.mockImplementation(async (_t: unknown, inputs: string[]) =>
    inputs.map(() => [1, 0])
  );
});

describe('accountKnowledgeStore — isolamento (SPEC 091 A-1)', () => {
  it('declara o escopo da conta', () => {
    const { db } = makeStoreDb();
    expect(accountKnowledgeStore(db, 'acct-a').scope).toEqual({
      kind: 'account',
      accountId: 'acct-a',
    });
  });

  it('a busca filtra a contagem e a RPC pela conta da store, e nunca toca a plataforma', async () => {
    const { db, state } = makeStoreDb();
    await accountKnowledgeStore(db, 'acct-a').search('preço do plano', {
      embeddingsTarget: T,
    });
    expect(state.calls[0]).toEqual({
      table: ACCOUNT_KNOWLEDGE_CHUNKS_TABLE,
      op: 'select',
      filters: [['account_id', 'acct-a']],
    });
    expect(state.rpcs[0].name).toBe(ACCOUNT_KNOWLEDGE_RPC);
    expect(state.rpcs[0].args.p_account_id).toBe('acct-a');
    expect(state.rpcs[0].args).not.toHaveProperty('p_plan_code');
    for (const name of touched(state)) {
      expect(name).not.toMatch(/^platform_|match_platform_/);
    }
  });

  it('a ingestão grava e apaga só fatias da conta da store', async () => {
    const { db, state } = makeStoreDb();
    await accountKnowledgeStore(db, 'acct-a').ingest(
      { id: 'd1', title: 'Doc', sourceType: 'text', content: 'texto' },
      { embeddingsTarget: T }
    );
    const del = state.calls.find((c) => c.op === 'delete');
    expect(del?.filters).toEqual([
      ['document_id', 'd1'],
      ['account_id', 'acct-a'],
    ]);
    const ins = state.calls.find((c) => c.op === 'insert');
    expect(ins?.rows?.every((r) => r.account_id === 'acct-a')).toBe(true);
    for (const name of touched(state)) {
      expect(name).not.toMatch(/^platform_/);
    }
  });

  it('duas stores de contas diferentes não compartilham filtro (sem estado entre chamadas)', async () => {
    const a = makeStoreDb();
    const b = makeStoreDb();
    await accountKnowledgeStore(a.db, 'acct-a').search('plano', {
      embeddingsTarget: null,
    });
    await accountKnowledgeStore(b.db, 'acct-b').search('plano', {
      embeddingsTarget: null,
    });
    expect(a.state.rpcs[0].args.p_account_id).toBe('acct-a');
    expect(b.state.rpcs[0].args.p_account_id).toBe('acct-b');
    expect(b.state.calls[0].filters).toEqual([['account_id', 'acct-b']]);
  });
});
