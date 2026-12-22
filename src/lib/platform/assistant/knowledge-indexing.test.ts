import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const h = vi.hoisted(() => ({
  ingest: vi.fn(),
  loadTarget: vi.fn(),
}));

vi.mock('@/lib/ai/platform-store', () => ({
  PLATFORM_KB_DOCUMENTS_TABLE: 'platform_kb_documents',
  platformKnowledgeStore: () => ({
    scope: { kind: 'platform' },
    ingest: h.ingest,
  }),
}));
vi.mock('./config', () => ({ loadPlatformEmbeddingsTarget: h.loadTarget }));
// O indexador importa os carregadores da conta; nenhum deles pode rodar aqui.
vi.mock('@/lib/ai/config', () => ({
  loadEmbeddingsTarget: () => {
    throw new Error('carregador de CONTA chamado no escopo da plataforma');
  },
}));
vi.mock('@/lib/ai/knowledge', () => ({
  ingestDocument: () => {
    throw new Error('ingestão de CONTA chamada no escopo da plataforma');
  },
}));

import {
  indexPendingPlatformDocuments,
  sweepPlatformKnowledgeIndexing,
} from './knowledge-indexing';

interface Op {
  table: string;
  kind: 'select' | 'update';
  patch?: Record<string, unknown>;
  columns?: string;
  filters: [string, unknown][];
}

const DOC = {
  id: 'pdoc-1',
  title: 'Guia',
  source_type: 'text',
  content: 'texto',
  status: 'pending',
  index_attempts: 0,
  index_started_at: null,
};

function makeDb(rows: Record<string, unknown>[] = [DOC]) {
  const ops: Op[] = [];
  const from = (table: string) => {
    const op: Op = { table, kind: 'select', filters: [] };
    ops.push(op);
    const resolve = () => {
      if (op.kind === 'select' && op.filters.some(([k]) => k === 'or')) {
        return { data: rows, error: null };
      }
      if (op.kind === 'update' && op.columns === undefined) {
        return { data: null, error: null };
      }
      if (op.kind === 'update') {
        // claim: devolve a linha já reivindicada
        const id = op.filters.find(([k]) => k === 'id')?.[1];
        const row = rows.find((r) => r.id === id);
        return {
          data: row ? { ...row, ...op.patch } : null,
          error: null,
        };
      }
      const id = op.filters.find(([k]) => k === 'id')?.[1];
      return { data: rows.find((r) => r.id === id) ?? null, error: null };
    };
    const c: Record<string, unknown> = {
      select: (cols: string) => {
        if (op.kind === 'update') op.columns = cols;
        else op.columns = cols;
        return c;
      },
      update: (patch: Record<string, unknown>) => {
        op.kind = 'update';
        op.patch = patch;
        op.columns = undefined;
        return c;
      },
      eq: (k: string, v: unknown) => (op.filters.push([k, v]), c),
      lt: (k: string, v: unknown) => (op.filters.push([`lt:${k}`, v]), c),
      or: (v: string) => (op.filters.push(['or', v]), c),
      order: () => c,
      limit: () => c,
      maybeSingle: () => Promise.resolve(resolve()),
      then: (f: (v: unknown) => unknown, r?: (e: unknown) => unknown) =>
        Promise.resolve(resolve()).then(f, r),
    };
    return c;
  };
  return { db: { from } as unknown as SupabaseClient, ops };
}

beforeEach(() => {
  h.ingest.mockReset();
  h.loadTarget.mockReset();
  h.ingest.mockResolvedValue({
    chunkCount: 2,
    embeddingModel: 'm',
    embedError: null,
  });
  h.loadTarget.mockResolvedValue({
    target: { provider: 'openai', apiKey: 'k' },
    corrupt: false,
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('indexPendingPlatformDocuments', () => {
  it('indexa na base do PRODUTO, sem filtro nem coluna de conta', async () => {
    const { db, ops } = makeDb();
    const counts = await indexPendingPlatformDocuments(db, ['pdoc-1']);

    expect(counts).toEqual({
      ready: 1,
      retry: 0,
      error: 0,
      skipped: 0,
      requeued: 0,
    });
    expect(new Set(ops.map((o) => o.table))).toEqual(
      new Set(['platform_kb_documents'])
    );
    for (const op of ops) {
      expect(op.filters.map(([k]) => k)).not.toContain('account_id');
      if (op.columns) expect(op.columns).not.toContain('account_id');
    }
    expect(h.ingest).toHaveBeenCalledWith(
      { id: 'pdoc-1', title: 'Guia', sourceType: 'text', content: 'texto' },
      { embeddingsTarget: { provider: 'openai', apiKey: 'k' } }
    );
    const final = ops.filter((o) => o.kind === 'update').at(-1);
    expect(final?.patch).toMatchObject({ status: 'ready', chunk_count: 2 });
  });

  it('documento que não está pending é pulado (sem ingestão)', async () => {
    const { db } = makeDb([]);
    const counts = await indexPendingPlatformDocuments(db, ['pdoc-x']);
    expect(counts.skipped).toBe(1);
    expect(h.ingest).not.toHaveBeenCalled();
  });

  it('falha de embedding volta para pending (nova tentativa), sem lançar', async () => {
    h.ingest.mockResolvedValueOnce({
      chunkCount: 2,
      embeddingModel: null,
      embedError: Object.assign(new Error('rate'), { code: 'rate_limited' }),
    });
    const { db, ops } = makeDb();
    const counts = await indexPendingPlatformDocuments(db, ['pdoc-1']);
    expect(counts.retry).toBe(1);
    const final = ops.filter((o) => o.kind === 'update').at(-1);
    expect(final?.patch).toMatchObject({
      status: 'pending',
      index_error: 'embeddings_failed:rate_limited',
    });
  });
});

describe('sweepPlatformKnowledgeIndexing', () => {
  it('varre só platform_kb_documents e carrega o alvo uma vez por ciclo', async () => {
    const rows = [DOC, { ...DOC, id: 'pdoc-2' }];
    const { db, ops } = makeDb(rows);
    const out = await sweepPlatformKnowledgeIndexing(
      db,
      new Date('2026-12-09T12:00:00Z')
    );
    expect(out).toMatchObject({ candidates: 2, claimed: 2, ready: 2 });
    expect(new Set(ops.map((o) => o.table))).toEqual(
      new Set(['platform_kb_documents'])
    );
    expect(h.loadTarget).toHaveBeenCalledTimes(1);
  });
});
