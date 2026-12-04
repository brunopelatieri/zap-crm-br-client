import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 F3: serviço da base de conhecimento com DUAS contas num banco
// em memória que aplica os filtros (service_role, como na v1). Mockados: o
// download da URL, a chave de embeddings, a busca híbrida e a atividade.

const h = vi.hoisted(() => ({
  extractUrl: vi.fn(),
  embeddings: vi.fn(),
  search: vi.fn(),
  activity: vi.fn<(...a: unknown[]) => Promise<void>>(async () => {}),
}));

vi.mock('./ingest/extract-url', () => ({ extractUrlText: h.extractUrl }));
vi.mock('./config', () => ({ loadEmbeddingsTarget: h.embeddings }));
vi.mock('./knowledge', () => ({ searchKnowledge: h.search }));
vi.mock('@/lib/activity/record', () => ({ recordActivity: h.activity }));

import { fakeDb, type Row } from './tools/test-fake-db';
import { IngestError } from './ingest/errors';
import { hashContent } from './ingest/indexer';
import {
  createKnowledgeDocument,
  deleteKnowledgeDocument,
  getKnowledgeDocument,
  listKnowledgeDocumentsPage,
  parseKnowledgeCreate,
  parseKnowledgePatch,
  parseKnowledgeSearch,
  reindexKnowledgeDocument,
  searchKnowledgeBase,
  updateKnowledgeDocument,
} from './knowledge-service';
import { WrittenRef } from '@/lib/service/read-after-write';
import type { ServiceCtx } from '@/lib/service/types';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const DOC_A = 'aaaaaaaa-6666-4000-8000-000000000001';
const FAQ_A = 'aaaaaaaa-6666-4000-8000-000000000003';
const DOC_B = 'bbbbbbbb-6666-4000-8000-000000000002';

function doc(id: string, accountId: string, over: Row = {}): Row {
  return {
    id,
    account_id: accountId,
    title: `Doc ${id.slice(0, 4)}`,
    content: 'Horário: 9h às 18h',
    content_hash: hashContent('Horário: 9h às 18h'),
    source_type: 'text',
    source_name: null,
    source_url: null,
    mime_type: null,
    status: 'ready',
    index_error: null,
    index_started_at: null,
    chunk_count: 1,
    char_count: 18,
    is_enabled: true,
    tags: ['horario'],
    indexed_at: '2026-11-01T00:00:00Z',
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
    ...over,
  };
}

function seed(): Record<string, Row[]> {
  return {
    ai_knowledge_documents: [
      doc(DOC_A, A),
      doc(FAQ_A, A, {
        source_type: 'faq',
        content: 'Q: Entrega?\nA: Sim.',
        created_at: '2026-11-02T00:00:00Z',
      }),
      doc(DOC_B, B, { title: 'Secret of B' }),
    ],
  };
}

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
  h.embeddings.mockResolvedValue({ target: null, corrupt: false });
});

describe('read', () => {
  it('lists only the account documents, newest first, without content', async () => {
    const { db } = fakeDb(seed());
    const page = await listKnowledgeDocumentsPage(ctx(db), {
      limit: 1,
      cursor: null,
    });
    expect(page.hasMore).toBe(true);
    expect(page.items).toHaveLength(1);
    const all = await listKnowledgeDocumentsPage(ctx(db), {
      limit: 10,
      cursor: null,
    });
    expect(all.items.map((d) => d.id).sort()).toEqual([DOC_A, FAQ_A].sort());
  });

  it('another account document → 404; faq returns its pairs', async () => {
    const { db } = fakeDb(seed());
    await expect(
      getKnowledgeDocument(ctx(db), { id: DOC_B })
    ).rejects.toMatchObject({ code: 'not_found', status: 404 });
    await expect(
      getKnowledgeDocument(ctx(db), { id: 'not-a-uuid' })
    ).rejects.toMatchObject({ code: 'not_found' });
    const faq = await getKnowledgeDocument(ctx(db), { id: FAQ_A });
    expect(faq.pairs).toEqual([{ question: 'Entrega?', answer: 'Sim.' }]);
  });
});

describe('parseKnowledgeCreate', () => {
  it.each([
    [{ source_type: 'file', title: 'x' }, /dashboard/],
    [{ source_type: 'pdf' }, /text, faq, url/],
    [
      { source_type: 'text', title: 'x', content: 'y', url: 'z' },
      /not accepted/,
    ],
    [{ source_type: 'text', title: '  ', content: 'y' }, /title/],
    [{ source_type: 'faq', title: 'x', pairs: 'no' }, /pairs/],
    [{ source_type: 'url' }, /url/],
  ])('refuses %j', (body, message) => {
    expect(() => parseKnowledgeCreate(body)).toThrow(message);
  });
});

describe('createKnowledgeDocument', () => {
  it('text: saves a pending row in the account, author = account owner', async () => {
    const { db, tables } = fakeDb(seed());
    const out = await createKnowledgeDocument(ctx(db), {
      source_type: 'text',
      title: ' Prices ',
      content: 'Plano X: R$ 10',
      tags: ['preco'],
    });
    const row = tables.ai_knowledge_documents.find((r) => r.id === out.id)!;
    expect(row).toMatchObject({
      account_id: A,
      created_by: 'owner-a',
      title: 'Prices',
      status: 'pending',
      source_type: 'text',
    });
    expect(h.activity.mock.calls[0][1]).toMatchObject({
      action: 'ai.knowledge_created',
      resourceLabel: 'Prices',
      metadata: { source_type: 'text' },
    });
  });

  it('Q-22: saved but the re-read fails → just the id, no throw', async () => {
    const fake = fakeDb(seed());
    type From = { from: (t: string) => unknown };
    const db = fake.db as unknown as From;
    const from = db.from;
    const broken = fakeDb({}, { failOn: ['ai_knowledge_documents'] })
      .db as unknown as From;
    db.from = (t) =>
      t === 'ai_knowledge_documents' && fake.writes.some((w) => w.table === t)
        ? broken.from(t)
        : from(t);
    const out = await createKnowledgeDocument(ctx(fake.db), {
      source_type: 'text',
      title: 'Prices',
      content: 'Plano Y: R$ 20',
    });
    const row = fake.tables.ai_knowledge_documents.at(-1)!;
    expect(row).toMatchObject({ title: 'Prices', status: 'pending' });
    expect(out).toEqual(new WrittenRef(row.id as string));
  });

  it('identical content → 409 duplicate_content', async () => {
    const { db } = fakeDb(seed());
    await expect(
      createKnowledgeDocument(ctx(db), {
        source_type: 'text',
        title: 'again',
        content: 'Horário: 9h às 18h',
      })
    ).rejects.toMatchObject({ code: 'duplicate_content', status: 409 });
  });

  it('quota from the trigger → 403 quota_exceeded with details', async () => {
    const { db } = fakeDb(seed());
    const realFrom = db.from.bind(db);
    (db as unknown as { from: unknown }).from = (t: string) => {
      const chain = realFrom(t) as unknown as Record<string, unknown>;
      return {
        ...chain,
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: {
                code: 'P0001',
                message: 'QUOTA_EXCEEDED:knowledge_documents:5:5',
              },
            }),
          }),
        }),
      };
    };
    await expect(
      createKnowledgeDocument(ctx(db), {
        source_type: 'text',
        title: 'x',
        content: 'brand new',
      })
    ).rejects.toMatchObject({
      code: 'quota_exceeded',
      status: 403,
      details: { metric: 'knowledge_documents', used: 5, limit: 5 },
    });
  });

  it('url: blocked address → 400 unsafe_url; page fetched → url document', async () => {
    const { db, tables } = fakeDb(seed());
    h.extractUrl.mockRejectedValueOnce(new IngestError('url_blocked', 'x'));
    await expect(
      createKnowledgeDocument(ctx(db), {
        source_type: 'url',
        url: 'http://169.254.169.254/',
      })
    ).rejects.toMatchObject({ code: 'unsafe_url', status: 400 });

    h.extractUrl.mockResolvedValueOnce({
      text: 'Page text',
      title: 'Page',
      finalUrl: 'https://example.com/a',
      mimeType: 'text/html',
    });
    const out = await createKnowledgeDocument(ctx(db), {
      source_type: 'url',
      url: 'https://example.com/a',
    });
    expect(
      tables.ai_knowledge_documents.find((r) => r.id === out.id)
    ).toMatchObject({
      source_type: 'url',
      source_url: 'https://example.com/a',
      title: 'Page',
    });
  });
});

describe('updateKnowledgeDocument', () => {
  it('another account document → 404, nothing written', async () => {
    const { db, writes } = fakeDb(seed());
    await expect(
      updateKnowledgeDocument(ctx(db), {
        id: DOC_B,
        patch: { title: 'mine now' },
      })
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(writes).toEqual([]);
  });

  it('tags and switch apply without reindex; new text reindexes', async () => {
    const { db, tables } = fakeDb(seed());
    const a = await updateKnowledgeDocument(ctx(db), {
      id: DOC_A,
      patch: { tags: ['x'], is_enabled: false },
    });
    expect(a.reindex).toBe(false);
    expect(a.document).toMatchObject({ tags: ['x'], is_enabled: false });

    const b = await updateKnowledgeDocument(ctx(db), {
      id: DOC_A,
      patch: { content: 'Horário: 8h às 20h' },
    });
    expect(b.reindex).toBe(true);
    expect(
      tables.ai_knowledge_documents.find((r) => r.id === DOC_A)
    ).toMatchObject({ status: 'pending', index_attempts: 0 });
  });

  it('same text → no reindex, no write', async () => {
    const { db, writes } = fakeDb(seed());
    const out = await updateKnowledgeDocument(ctx(db), {
      id: DOC_A,
      patch: { content: 'Horário: 9h às 18h' },
    });
    expect(out.reindex).toBe(false);
    expect(writes).toEqual([]);
  });

  it('content on faq / pairs on text → 400', async () => {
    const { db } = fakeDb(seed());
    await expect(
      updateKnowledgeDocument(ctx(db), { id: FAQ_A, patch: { content: 'x' } })
    ).rejects.toMatchObject({ code: 'bad_request' });
    await expect(
      updateKnowledgeDocument(ctx(db), { id: DOC_A, patch: { pairs: [] } })
    ).rejects.toMatchObject({ code: 'bad_request' });
  });

  it('parse refuses unknown fields and an empty body', () => {
    expect(() => parseKnowledgePatch({ source_type: 'url' })).toThrow(
      /not a known field/
    );
    expect(() => parseKnowledgePatch({})).toThrow(/Nothing to update/);
  });
});

describe('deleteKnowledgeDocument', () => {
  it('deletes only in the account; another account → 404 and its row stays', async () => {
    const { db, tables } = fakeDb(seed());
    await expect(
      deleteKnowledgeDocument(ctx(db), { id: DOC_B })
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(tables.ai_knowledge_documents.some((r) => r.id === DOC_B)).toBe(
      true
    );
    expect(await deleteKnowledgeDocument(ctx(db), { id: DOC_A })).toEqual({
      id: DOC_A,
      deleted: true,
    });
    expect(h.activity.mock.calls[0][1]).toMatchObject({
      action: 'ai.knowledge_deleted',
      resourceLabel: 'Doc aaaa',
    });
  });
});

describe('reindexKnowledgeDocument', () => {
  const now = new Date('2026-12-03T12:00:00Z');

  it('queues a ready document; another account → 404', async () => {
    const { db, tables } = fakeDb(seed());
    await expect(
      reindexKnowledgeDocument(ctx(db), { id: DOC_B }, now)
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(await reindexKnowledgeDocument(ctx(db), { id: DOC_A }, now)).toEqual(
      { id: DOC_A, status: 'pending' }
    );
    expect(
      tables.ai_knowledge_documents.find((r) => r.id === DOC_A)
    ).toMatchObject({ status: 'pending', index_attempts: 0 });
  });

  it('being indexed now → 409 invalid_state; stale orphan → queued', async () => {
    const tables = seed();
    tables.ai_knowledge_documents[0].status = 'indexing';
    tables.ai_knowledge_documents[0].index_started_at = '2026-12-03T11:58:00Z';
    const { db } = fakeDb(tables);
    await expect(
      reindexKnowledgeDocument(ctx(db), { id: DOC_A }, now)
    ).rejects.toMatchObject({ code: 'invalid_state', status: 409 });
    tables.ai_knowledge_documents[0].index_started_at = '2026-12-03T11:00:00Z';
    await expect(
      reindexKnowledgeDocument(ctx(db), { id: DOC_A }, now)
    ).resolves.toMatchObject({ status: 'pending' });
  });

  it('unreadable embeddings key → 409 not_configured, nothing queued', async () => {
    const { db, writes } = fakeDb(seed());
    h.embeddings.mockResolvedValueOnce({ target: null, corrupt: true });
    await expect(
      reindexKnowledgeDocument(ctx(db), { id: DOC_A }, now)
    ).rejects.toMatchObject({ code: 'not_configured' });
    expect(writes).toEqual([]);
  });
});

describe('searchKnowledgeBase', () => {
  it('validates the body', () => {
    expect(() => parseKnowledgeSearch({ query: ' ' })).toThrow(/query/);
    expect(() => parseKnowledgeSearch({ query: 'x', max_distance: 3 })).toThrow(
      /between 0 and 2/
    );
    expect(() => parseKnowledgeSearch({ query: 'x', k: 3 })).toThrow(
      /not a known field/
    );
  });

  it('runs the account search with the service-role client and maps the hits', async () => {
    const { db } = fakeDb(seed());
    h.search.mockResolvedValueOnce({
      hits: [
        {
          chunkId: 'c1',
          documentId: DOC_A,
          title: 'Doc',
          heading: null,
          content: 'Horário',
          distance: 0.2,
          lexicalRank: 1,
          score: 0.03,
          origin: 'both',
        },
      ],
      searchFailed: false,
      usedEmbedding: true,
      embeddingFailed: false,
      knowledgeEmpty: false,
    });
    const out = await searchKnowledgeBase(ctx(db), {
      query: 'que horas abre?',
      max_distance: 0.4,
    });
    expect(h.search.mock.calls[0][0]).toBe(db);
    expect(h.search.mock.calls[0][1]).toBe(A);
    expect(h.search.mock.calls[0][4]).toMatchObject({ maxDistance: 0.4 });
    expect(out.hits[0]).toMatchObject({ chunk_id: 'c1', document_id: DOC_A });
    expect(out.max_distance).toBe(0.4);
  });
});
