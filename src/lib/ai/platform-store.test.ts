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
  normalizePlanCode,
  platformKnowledgeStore,
  PLATFORM_KB_CHUNKS_TABLE,
  PLATFORM_KB_RPC,
  PLATFORM_KNOWLEDGE_TOP_K,
} from './platform-store';
import { KNOWLEDGE_MAX_DISTANCE, KNOWLEDGE_TOP_K } from './defaults';
import { accountKnowledgeStore } from './account-store';
import { PLATFORM_TURN_MAX_TOOL_CALLS } from '@/lib/platform/assistant/limits';
import { MAX_CITED_SOURCES } from '@/lib/platform/assistant/citations';
import { SEARCH_TOP_K } from '@/lib/platform/assistant/tools';
import { makeStoreDb, touched } from './store-test-db';
import hybridRows from './__fixtures__/match-hybrid-rows.json';

const T = { provider: 'openrouter' as const, apiKey: 'k-platform' };

beforeEach(() => {
  h.embedTexts.mockReset();
  h.embedTexts.mockImplementation(async (_t: unknown, inputs: string[]) =>
    inputs.map(() => [0, 1])
  );
});

describe('platformKnowledgeStore — escopo', () => {
  it('declara o escopo de plataforma, sem conta', () => {
    const { db } = makeStoreDb();
    expect(platformKnowledgeStore(db).scope).toEqual({ kind: 'platform' });
  });
});

describe('platformKnowledgeStore.search', () => {
  it('chama match_platform_kb_hybrid sem p_account_id e com o plano de quem pergunta', async () => {
    const { db, state } = makeStoreDb({ rpcRows: hybridRows });
    const out = await platformKnowledgeStore(db).search(
      'Como configuro o preço do plano?',
      { embeddingsTarget: T },
      { planCode: 'pro' }
    );
    expect(state.rpcs).toHaveLength(1);
    expect(state.rpcs[0].name).toBe(PLATFORM_KB_RPC);
    expect(state.rpcs[0].args).toEqual({
      p_plan_code: 'pro',
      p_query: 'configuro or preço or plano',
      p_query_embedding: '[0,1]',
      p_embedding_model: 'openai/text-embedding-3-small',
      p_match_count: PLATFORM_KNOWLEDGE_TOP_K,
      p_max_distance: KNOWLEDGE_MAX_DISTANCE,
    });
    expect(state.rpcs[0].args).not.toHaveProperty('p_account_id');
    expect(out.hits.map((x) => x.origin)).toEqual(['both', 'lexical']);
    expect(out.searchFailed).toBe(false);
  });

  it('sem plano, ou com código inválido, manda p_plan_code nulo (só documentos {all})', async () => {
    for (const planCode of [
      undefined,
      null,
      '',
      "pro' or '1'='1",
      'x'.repeat(65),
    ]) {
      const { db, state } = makeStoreDb();
      await platformKnowledgeStore(db).search(
        'preço',
        { embeddingsTarget: null },
        {
          planCode,
        }
      );
      expect(state.rpcs[0].args.p_plan_code).toBeNull();
    }
  });

  it('a contagem barata olha a base do produto inteira, sem filtro de conta', async () => {
    const { db, state } = makeStoreDb();
    await platformKnowledgeStore(db).search('preço', {
      embeddingsTarget: null,
    });
    const count = state.calls.find((c) => c.op === 'select');
    expect(count).toEqual({
      table: PLATFORM_KB_CHUNKS_TABLE,
      op: 'select',
      filters: [],
    });
  });

  it('base vazia: nem embedding nem RPC', async () => {
    const { db, state } = makeStoreDb({ chunkCount: 0 });
    const out = await platformKnowledgeStore(db).search('preço', {
      embeddingsTarget: T,
    });
    expect(out.knowledgeEmpty).toBe(true);
    expect(h.embedTexts).not.toHaveBeenCalled();
    expect(state.rpcs).toEqual([]);
  });

  it('nunca toca tabela nem RPC de conta', async () => {
    const { db, state } = makeStoreDb({ rpcRows: hybridRows });
    await platformKnowledgeStore(db).search('preço do plano', {
      embeddingsTarget: T,
    });
    for (const name of touched(state)) {
      expect(name).not.toMatch(/^ai_|match_ai_/);
    }
  });

  it('falha da RPC vira searchFailed, sem lançar', async () => {
    const { db } = makeStoreDb();
    (db as unknown as { rpc: () => Promise<unknown> }).rpc = () =>
      Promise.resolve({ data: null, error: { message: 'boom' } });
    const out = await platformKnowledgeStore(db).search('preço', {
      embeddingsTarget: null,
    });
    expect(out).toMatchObject({ hits: [], searchFailed: true });
  });
});

describe('número de trechos (SPEC 093 F4, R-3)', () => {
  const quantos = async (
    store: ReturnType<typeof platformKnowledgeStore>,
    state: ReturnType<typeof makeStoreDb>['state'],
    k?: number
  ) => {
    await store.search('preço', { embeddingsTarget: null }, { k });
    return state.rpcs.at(-1)?.args.p_match_count;
  };

  it('sem `k`, a plataforma pede 10 e a conta segue em 5', async () => {
    const { db, state } = makeStoreDb();
    expect(await quantos(platformKnowledgeStore(db), state)).toBe(10);
    expect(await quantos(accountKnowledgeStore(db, 'acc-1'), state)).toBe(
      KNOWLEDGE_TOP_K
    );
    expect(KNOWLEDGE_TOP_K).toBe(5);
  });

  it('`k` pedido vale mais que o padrão da plataforma', async () => {
    const { db, state } = makeStoreDb();
    expect(await quantos(platformKnowledgeStore(db), state, 3)).toBe(3);
  });

  it('prompt e buscas do modelo cabem no teto de fontes citadas', () => {
    expect(
      PLATFORM_KNOWLEDGE_TOP_K + PLATFORM_TURN_MAX_TOOL_CALLS * SEARCH_TOP_K
    ).toBeLessThanOrEqual(MAX_CITED_SOURCES);
  });
});

describe('platformKnowledgeStore.ingest', () => {
  it('grava fatias em platform_kb_chunks SEM account_id e apaga só pelo documento', async () => {
    const { db, state } = makeStoreDb();
    const out = await platformKnowledgeStore(db).ingest(
      {
        id: 'pdoc-1',
        title: 'Guia de planos',
        sourceType: 'text',
        content: '## Preços\n\nO plano Pro custa R$ 99.',
      },
      { embeddingsTarget: T }
    );
    expect(out).toMatchObject({
      chunkCount: 1,
      embeddingModel: 'openai/text-embedding-3-small',
      embedError: null,
    });
    const del = state.calls.find((c) => c.op === 'delete');
    expect(del).toEqual({
      table: PLATFORM_KB_CHUNKS_TABLE,
      op: 'delete',
      filters: [['document_id', 'pdoc-1']],
    });
    const ins = state.calls.find((c) => c.op === 'insert');
    expect(ins?.table).toBe(PLATFORM_KB_CHUNKS_TABLE);
    expect(ins?.rows?.[0]).toEqual({
      document_id: 'pdoc-1',
      chunk_index: 0,
      content: 'Guia de planos › Preços\n\nO plano Pro custa R$ 99.',
      heading: 'Guia de planos › Preços',
      embedding: '[0,1]',
      embedding_model: 'openai/text-embedding-3-small',
    });
    expect(ins?.rows?.[0]).not.toHaveProperty('account_id');
    for (const name of touched(state)) {
      expect(name).not.toMatch(/^ai_/);
    }
  });

  it('falha de embedding guarda as fatias só léxicas e devolve o erro', async () => {
    const boom = new Error('rate limited');
    h.embedTexts.mockRejectedValueOnce(boom);
    const { db, state } = makeStoreDb();
    const out = await platformKnowledgeStore(db).ingest(
      { id: 'pdoc-2', title: 'FAQ', sourceType: 'text', content: 'texto' },
      { embeddingsTarget: T }
    );
    expect(out.embedError).toBe(boom);
    const ins = state.calls.find((c) => c.op === 'insert');
    expect(ins?.rows?.[0]).toMatchObject({
      embedding: null,
      embedding_model: null,
    });
  });
});

describe('normalizePlanCode', () => {
  it('aceita códigos de plano e recusa o resto', () => {
    expect(normalizePlanCode(' pro ')).toBe('pro');
    expect(normalizePlanCode('vn_personal')).toBe('vn_personal');
    expect(normalizePlanCode('plano-2')).toBe('plano-2');
    expect(normalizePlanCode('com espaço')).toBeNull();
    expect(normalizePlanCode('')).toBeNull();
    expect(normalizePlanCode(undefined)).toBeNull();
  });
});
