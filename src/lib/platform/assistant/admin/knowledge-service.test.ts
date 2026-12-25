import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('o teste deve injetar o db');
  },
}));
const search = vi.fn();
vi.mock('@/lib/ai/platform-store', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/platform-store')>()),
  platformKnowledgeStore: () => ({ search: (...a: unknown[]) => search(...a) }),
}));
vi.mock('../config', async (orig) => ({
  ...(await orig<typeof import('../config')>()),
  loadPlatformEmbeddingsTarget: async () => ({ target: null, corrupt: false }),
}));

import { consoleAdminCtx } from './context';
import {
  createPlatformDocument,
  PLATFORM_KB_LIST_LIMIT,
  deletePlatformDocument,
  parseAudience,
  parsePlatformKbCreate,
  parsePlatformKbPatch,
  parsePlatformKbSearch,
  searchPlatformKnowledge,
  updatePlatformDocument,
} from './knowledge-service';
import { makeFakeDb, type RecordedOp } from './test-support';

const OWNER = { email: 'dono@zap.com', userId: 'u1' };
const DOC = '33333333-3333-4333-8333-333333333333';
const SECRET_TEXT = 'Conteudo interno que nao pode ir para a auditoria';

beforeEach(() => {
  search.mockReset().mockResolvedValue({
    hits: [],
    searchFailed: false,
    usedEmbedding: false,
    embeddingFailed: false,
    knowledgeEmpty: true,
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('parseAudience', () => {
  it('ausente, null, "all" e ["all"] valem todo plano', () => {
    for (const v of [undefined, null, 'all', ['all']]) {
      expect(parseAudience(v)).toEqual({ ok: true, data: ['all'] });
    }
  });

  it('lista de códigos é aparada e deduplicada (caixa preservada)', () => {
    expect(parseAudience([' pro ', 'pro', 'basic'])).toEqual({
      ok: true,
      data: ['pro', 'basic'],
    });
  });

  it('rejeita vazio, tipo errado, misturar all com códigos e lista enorme', () => {
    for (const v of [[], 5, {}, ['all', 'pro'], ['pro', 'ALL'], [1], ['']]) {
      expect(parseAudience(v)).toMatchObject({
        ok: false,
        code: 'invalid_audience',
      });
    }
    const many = Array.from({ length: 51 }, (_, i) => `plan${i}`);
    expect(parseAudience(many)).toMatchObject({ code: 'invalid_audience' });
  });
});

describe('parsePlatformKbCreate / Patch / Search', () => {
  it('arquivo vai pelo upload; tipo desconhecido e campo extra são 400', () => {
    expect(parsePlatformKbCreate({ source_type: 'file' })).toMatchObject({
      ok: false,
    });
    expect(parsePlatformKbCreate({ source_type: 'pdf' })).toMatchObject({
      ok: false,
    });
    expect(
      parsePlatformKbCreate({
        source_type: 'text',
        title: 't',
        content: 'c',
        url: 'x',
      })
    ).toMatchObject({ ok: false });
  });

  it('texto válido leva audience adiante sem validar plano (puro)', () => {
    expect(
      parsePlatformKbCreate({
        source_type: 'text',
        title: 'T',
        content: 'C',
        audience: ['pro'],
      })
    ).toMatchObject({ ok: true, data: { audience: ['pro'] } });
  });

  it('patch vazio ou desconhecido é 400', () => {
    expect(parsePlatformKbPatch({})).toMatchObject({ ok: false });
    expect(parsePlatformKbPatch({ foo: 1 })).toMatchObject({ ok: false });
    expect(parsePlatformKbPatch({ is_enabled: 'x' })).toMatchObject({
      ok: false,
    });
    expect(parsePlatformKbPatch({ is_enabled: false })).toMatchObject({
      ok: true,
    });
  });

  it('busca: query obrigatória, plano aparado, distância limitada', () => {
    expect(parsePlatformKbSearch({ query: '  ' })).toMatchObject({ ok: false });
    expect(parsePlatformKbSearch({ query: 'q', x: 1 })).toMatchObject({
      ok: false,
    });
    expect(
      parsePlatformKbSearch({ query: 'q', max_distance: 5 })
    ).toMatchObject({ ok: false });
    expect(parsePlatformKbSearch({ query: ' q ', plan_code: 'PRO' })).toEqual({
      ok: true,
      data: { query: 'q', plan_code: 'PRO' },
    });
  });

  it('busca: k inteiro de 1 a 20', () => {
    for (const k of [0, 21, 2.5, '5', null]) {
      expect(parsePlatformKbSearch({ query: 'q', k })).toMatchObject({
        ok: false,
      });
    }
    expect(parsePlatformKbSearch({ query: 'q', k: 20 })).toEqual({
      ok: true,
      data: { query: 'q', k: 20 },
    });
  });
});

describe('createPlatformDocument', () => {
  function setup(plans: string[] = ['pro'], duplicate = false, docCount = 0) {
    const fake = makeFakeDb((op: RecordedOp) => {
      if (op.table === 'plans')
        return { data: plans.map((code) => ({ code })) };
      if (op.table === 'platform_kb_documents' && op.op === 'select') {
        // A contagem (`head`) não filtra; a checagem de duplicata filtra por hash.
        if (!op.filters.some(([k]) => k === 'content_hash')) {
          return { count: docCount };
        }
        return { data: duplicate ? { id: DOC, title: 'Já existe' } : null };
      }
      if (op.table === 'platform_kb_documents' && op.op === 'insert') {
        return { data: { id: DOC } };
      }
      return { data: null };
    });
    return { ...fake, ctx: consoleAdminCtx(fake.db, OWNER) };
  }
  const input = {
    source_type: 'text' as const,
    title: 'Guia de canais',
    content: SECRET_TEXT,
    audience: ['pro'] as unknown,
  };

  it('grava pending com audience e created_by; auditoria sem o texto', async () => {
    const { ctx, writes, audits } = setup();
    const r = await createPlatformDocument(ctx, input as never);
    expect(r).toEqual({ ok: true, data: { id: DOC, status: 'pending' } });
    const ins = writes().find((o) => o.table === 'platform_kb_documents')!;
    expect(ins.payload).toMatchObject({
      created_by: 'u1',
      audience: ['pro'],
      status: 'pending',
      source_type: 'text',
    });
    const [audit] = audits();
    expect(audit).toMatchObject({
      actor: 'console:dono@zap.com',
      action: 'assistant.document.create',
      payload: { documentId: DOC, audience: ['pro'] },
    });
    expect(JSON.stringify(audit)).not.toContain(SECRET_TEXT);
  });

  it('plano inexistente no público = 400 unknown_plan e nada é gravado', async () => {
    const { ctx, writes } = setup([]);
    const r = await createPlatformDocument(ctx, input as never);
    expect(r).toMatchObject({ ok: false, status: 400, code: 'unknown_plan' });
    expect(writes()).toHaveLength(0);
  });

  it('público "all" não consulta plans', async () => {
    const { ctx, ops } = setup();
    await createPlatformDocument(ctx, { ...input, audience: 'all' } as never);
    expect(ops.some((o) => o.table === 'plans')).toBe(false);
  });

  it('conteúdo idêntico = 409 duplicate_content', async () => {
    const { ctx, writes } = setup(['pro'], true);
    const r = await createPlatformDocument(ctx, input as never);
    expect(r).toMatchObject({
      ok: false,
      status: 409,
      code: 'duplicate_content',
    });
    expect(writes()).toHaveLength(0);
  });
});

describe('createPlatformDocument — teto de documentos (F4B-8)', () => {
  const input = {
    source_type: 'text' as const,
    title: 'Guia',
    content: 'Conteudo qualquer',
    audience: 'all' as unknown,
  };
  function setupCount(docCount: number) {
    const fake = makeFakeDb((op: RecordedOp) => {
      if (op.table === 'platform_kb_documents' && op.op === 'select') {
        if (!op.filters.some(([k]) => k === 'content_hash')) {
          return { count: docCount };
        }
        return { data: null };
      }
      if (op.table === 'platform_kb_documents' && op.op === 'insert') {
        return { data: { id: DOC } };
      }
      return { data: null };
    });
    return { ...fake, ctx: consoleAdminCtx(fake.db, OWNER) };
  }

  it('na marca do teto (500) recusa com 409 document_limit_reached e não grava', async () => {
    const { ctx, writes } = setupCount(PLATFORM_KB_LIST_LIMIT);
    const r = await createPlatformDocument(ctx, input as never);
    expect(r).toMatchObject({
      ok: false,
      status: 409,
      code: 'document_limit_reached',
    });
    expect(writes()).toHaveLength(0);
  });

  it('um abaixo do teto ainda grava', async () => {
    const { ctx, writes } = setupCount(PLATFORM_KB_LIST_LIMIT - 1);
    const r = await createPlatformDocument(ctx, input as never);
    expect(r).toEqual({ ok: true, data: { id: DOC, status: 'pending' } });
    expect(writes().some((o) => o.table === 'platform_kb_documents')).toBe(
      true
    );
  });

  it('erro ao contar não deixa passar (falha fechada)', async () => {
    const fake = makeFakeDb((op: RecordedOp) =>
      op.table === 'platform_kb_documents' &&
      !op.filters.some(([k]) => k === 'content_hash')
        ? { error: { message: 'boom' } }
        : { data: null }
    );
    const r = await createPlatformDocument(
      consoleAdminCtx(fake.db, OWNER),
      input as never
    );
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(fake.writes()).toHaveLength(0);
  });
});

describe('updatePlatformDocument', () => {
  const CURRENT = {
    id: DOC,
    title: 'Título',
    source_type: 'text',
    content_hash: 'abc',
    content: 'x',
    status: 'indexed',
    audience: ['all'],
    tags: [],
    is_enabled: true,
  };
  function setup() {
    const fake = makeFakeDb((op: RecordedOp) => {
      if (op.table === 'plans') return { data: [{ code: 'pro' }] };
      if (op.table === 'platform_kb_documents') {
        if (op.op === 'update') return { data: [{ id: DOC }] };
        return { data: CURRENT };
      }
      return { data: null };
    });
    return { ...fake, ctx: consoleAdminCtx(fake.db, OWNER) };
  }

  it('trocar só o público vale na hora: não volta a pending nem reindexa', async () => {
    const { ctx, writes, audits } = setup();
    const r = await updatePlatformDocument(ctx, {
      id: DOC,
      patch: { audience: ['pro'] },
    });
    expect(r.ok && r.data.reindex).toBe(false);
    const upd = writes().find((o) => o.op === 'update')!;
    expect(upd.payload).toEqual({ audience: ['pro'] });
    expect(audits()[0]).toMatchObject({
      action: 'assistant.document.update',
      payload: { audience: ['pro'], reindexed: false },
    });
  });

  it('público com plano inexistente é 400 e nada é gravado', async () => {
    const fake = makeFakeDb((op) =>
      op.table === 'plans' ? { data: [] } : { data: { ...CURRENT } }
    );
    const r = await updatePlatformDocument(consoleAdminCtx(fake.db, OWNER), {
      id: DOC,
      patch: { audience: ['fantasma'] },
    });
    expect(r).toMatchObject({ ok: false, code: 'unknown_plan' });
    expect(fake.writes()).toHaveLength(0);
  });

  it('texto novo volta a pending e pede reindexação; auditoria sem o texto', async () => {
    const { ctx, writes, audits } = setup();
    const r = await updatePlatformDocument(ctx, {
      id: DOC,
      patch: { content: SECRET_TEXT },
    });
    expect(r.ok && r.data.reindex).toBe(true);
    const upd = writes().find((o) => o.op === 'update')!;
    expect(upd.payload).toMatchObject({ status: 'pending', index_attempts: 0 });
    expect(JSON.stringify(audits())).not.toContain(SECRET_TEXT);
  });

  it('desligar (is_enabled) não reindexa', async () => {
    const { ctx, writes } = setup();
    const r = await updatePlatformDocument(ctx, {
      id: DOC,
      patch: { is_enabled: false },
    });
    expect(r.ok && r.data.reindex).toBe(false);
    expect(writes().find((o) => o.op === 'update')!.payload).toEqual({
      is_enabled: false,
    });
  });

  it('id inválido e documento inexistente são 404', async () => {
    const { ctx } = setup();
    expect(
      await updatePlatformDocument(ctx, {
        id: 'x',
        patch: { is_enabled: true },
      })
    ).toMatchObject({ status: 404 });
    const none = makeFakeDb(() => ({ data: null }));
    expect(
      await updatePlatformDocument(consoleAdminCtx(none.db, OWNER), {
        id: DOC,
        patch: { is_enabled: true },
      })
    ).toMatchObject({ status: 404 });
  });
});

describe('deletePlatformDocument', () => {
  it('apaga e audita id e título', async () => {
    const fake = makeFakeDb((op) =>
      op.op === 'delete'
        ? { data: [{ id: DOC, title: 'Guia' }] }
        : { data: null }
    );
    const r = await deletePlatformDocument(consoleAdminCtx(fake.db, OWNER), {
      id: DOC,
    });
    expect(r).toEqual({ ok: true, data: { id: DOC, deleted: true } });
    expect(fake.audits()[0]).toMatchObject({
      action: 'assistant.document.delete',
      payload: { documentId: DOC, title: 'Guia' },
    });
  });

  it('inexistente = 404 e sem auditoria', async () => {
    const fake = makeFakeDb(() => ({ data: [] }));
    const r = await deletePlatformDocument(consoleAdminCtx(fake.db, OWNER), {
      id: DOC,
    });
    expect(r).toMatchObject({ ok: false, status: 404 });
    expect(fake.audits()).toHaveLength(0);
  });
});

describe('searchPlatformKnowledge', () => {
  it('repassa o plano escolhido ao filtro de público da RPC', async () => {
    const fake = makeFakeDb();
    const ctx = consoleAdminCtx(fake.db, OWNER);
    await searchPlatformKnowledge(ctx, {
      query: 'como conectar',
      plan_code: 'pro',
    });
    expect(search.mock.calls[0][2]).toMatchObject({ planCode: 'pro' });
    await searchPlatformKnowledge(ctx, { query: 'como conectar' });
    expect(search.mock.calls[1][2]).toMatchObject({ planCode: null });
    // Sem `k`, quem decide é a store: o mesmo número que o assistente usa.
    expect(search.mock.calls[1][2].k).toBeUndefined();
    await searchPlatformKnowledge(ctx, { query: 'como conectar', k: 20 });
    expect(search.mock.calls[2][2]).toMatchObject({ k: 20 });
  });
});
