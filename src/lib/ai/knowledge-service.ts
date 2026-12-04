// ============================================================
// Serviço da base de conhecimento do agente (SPEC 090 F3, §4.2).
//
// Documentos de texto, pergunta e resposta ou URL (arquivo binário fica
// só no painel nesta SPEC), no padrão `(ctx: ServiceCtx, input)`. A regra
// de ingestão já mora em `ingest/` (SPEC 089 F2); aqui só se embrulha com
// conta, erros estáveis e atividade.
//
//   * Todo acesso filtra `account_id` (na v1 o `ctx.db` é service_role).
//   * A indexação roda fora da requisição: o serviço devolve QUAIS
//     documentos indexar e a rota chama `scheduleIndexing` (o `after()`
//     é coisa de rota).
//   * URL importada sai por `extractUrlText` (endereço checado em cada
//     salto, sem redirecionamento automático, só texto). Endereço interno
//     ou privado → 400 `unsafe_url`.
//   * Quota `knowledge_documents` é do banco (103): 403 `quota_exceeded`.
// ============================================================

import { recordActivity } from '@/lib/activity/record';
import { keysetFilter, type Cursor } from '@/lib/api/v1/pagination';
import {
  QUOTA_EXCEEDED_STATUS,
  quotaDetails,
  quotaMessage,
} from '@/lib/api/v1/quota';
import { isUuid } from '@/lib/api/uuid';
import { toActivityActor, auditUserIdOf } from '@/lib/service/context';
import {
  badRequestError,
  internalError,
  invalidState,
  notConfigured,
  notFound,
} from '@/lib/service/errors';
import {
  readAfterWrite,
  type WrittenRef,
} from '@/lib/service/read-after-write';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

import { loadEmbeddingsTarget } from './config';
import { KNOWLEDGE_MAX_DISTANCE, KNOWLEDGE_TOP_K } from './defaults';
import {
  cleanContent,
  cleanTitle,
  createKnowledgeDocument as insertKnowledgeDocument,
  normalizeTags,
  type SourceType,
} from './ingest/documents';
import { IngestError } from './ingest/errors';
import { extractUrlText } from './ingest/extract-url';
import { buildFaqText, normalizeFaqPairs, parseFaqText } from './ingest/faq';
import { hashContent } from './ingest/indexer';
import { INDEXING_STALE_MINUTES } from './ingest/limits';
import { searchKnowledge } from './knowledge';
import { buildLexicalQuery, buildRetrievalQuery } from './query';

const SUMMARY_COLUMNS =
  'id, title, source_type, source_name, source_url, mime_type, status, ' +
  'index_error, chunk_count, char_count, is_enabled, tags, indexed_at, ' +
  'created_at, updated_at';

export interface KnowledgeDocumentSummary {
  id: string;
  title: string;
  source_type: SourceType;
  source_name: string | null;
  source_url: string | null;
  mime_type: string | null;
  /** pending | indexing | ready | error */
  status: string;
  /** Código curto (`empty_text`, `embeddings_key_unreadable`…). */
  index_error: string | null;
  chunk_count: number | null;
  char_count: number | null;
  is_enabled: boolean;
  tags: string[];
  indexed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface KnowledgeDocument extends KnowledgeDocumentSummary {
  content: string;
  /** Só em `faq`. */
  pairs?: { question: string; answer: string }[];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * `IngestError` → `ServiceError`. Os códigos da ingestão já são estáveis
 * (a tela os traduz) e seguem como estão; entrada inválida vira
 * `bad_request` e endereço bloqueado, `unsafe_url`.
 */
export function fromIngestError(err: IngestError): ServiceError {
  if (err.code === 'invalid_input' || err.code === 'faq_invalid') {
    return new ServiceError('bad_request', err.message, 400, {
      reason: err.code,
    });
  }
  if (err.code === 'url_blocked') {
    return new ServiceError(
      'unsafe_url',
      'That address is internal, private or not allowed.',
      400
    );
  }
  return new ServiceError(err.code, err.message, err.status);
}

async function guardIngest<T>(run: () => Promise<T> | T): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof IngestError) throw fromIngestError(err);
    throw err;
  }
}

// ------------------------------------------------------------
// Leitura
// ------------------------------------------------------------

export async function listKnowledgeDocumentsPage(
  ctx: ServiceCtx,
  input: { limit: number; cursor: Cursor | null }
): Promise<{ items: KnowledgeDocumentSummary[]; hasMore: boolean }> {
  let query = ctx.db
    .from('ai_knowledge_documents')
    .select(SUMMARY_COLUMNS)
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);
  const filter = keysetFilter(input.cursor);
  if (filter) query = query.or(filter);
  const { data, error } = await query;
  if (error) throw internalError('knowledge list failed', error);
  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  return {
    items: rows.slice(0, input.limit).map(toSummary),
    hasMore: rows.length > input.limit,
  };
}

/** Campo a campo: nada além do contrato sai (nem `account_id`, nem
 *  `created_by`, nem o hash), qualquer que seja o `select`. */
function toSummary(row: Record<string, unknown>): KnowledgeDocumentSummary {
  return {
    id: row.id as string,
    title: row.title as string,
    source_type: row.source_type as SourceType,
    source_name: (row.source_name as string | null) ?? null,
    source_url: (row.source_url as string | null) ?? null,
    mime_type: (row.mime_type as string | null) ?? null,
    status: row.status as string,
    index_error: (row.index_error as string | null) ?? null,
    chunk_count: (row.chunk_count as number | null) ?? null,
    char_count: (row.char_count as number | null) ?? null,
    is_enabled: row.is_enabled === true,
    tags: (row.tags as string[] | null) ?? [],
    indexed_at: (row.indexed_at as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  };
}

export async function getKnowledgeDocument(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<KnowledgeDocument> {
  if (!isUuid(input.id)) throw notFound('Document');
  return loadDocument(ctx, input.id);
}

/** O documento inteiro, já sabendo que o id é um uuid. */
async function loadDocument(
  ctx: ServiceCtx,
  id: string
): Promise<KnowledgeDocument> {
  const { data, error } = await ctx.db
    .from('ai_knowledge_documents')
    .select(`${SUMMARY_COLUMNS}, content`)
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw internalError('knowledge load failed', error);
  if (!data) throw notFound('Document');
  const row = data as unknown as Record<string, unknown>;
  const doc: KnowledgeDocument = {
    ...toSummary(row),
    content: (row.content as string) ?? '',
  };
  return doc.source_type === 'faq'
    ? { ...doc, pairs: parseFaqText(doc.content) }
    : doc;
}

// ------------------------------------------------------------
// Criar
// ------------------------------------------------------------

export type KnowledgeCreateInput =
  | { source_type: 'text'; title: string; content: string; tags?: unknown }
  | { source_type: 'faq'; title: string; pairs: unknown; tags?: unknown }
  | { source_type: 'url'; url: string; title?: string; tags?: unknown };

const CREATE_KEYS: Record<KnowledgeCreateInput['source_type'], string[]> = {
  text: ['source_type', 'title', 'content', 'tags'],
  faq: ['source_type', 'title', 'pairs', 'tags'],
  url: ['source_type', 'url', 'title', 'tags'],
};

/** Corpo do `POST /knowledge/documents`, fechado por `source_type`. */
export function parseKnowledgeCreate(body: unknown): KnowledgeCreateInput {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  const type = body.source_type;
  if (type === 'file') {
    throw badRequestError(
      "'source_type' file is not accepted: upload files in the dashboard"
    );
  }
  if (type !== 'text' && type !== 'faq' && type !== 'url') {
    throw badRequestError("'source_type' must be one of: text, faq, url");
  }
  for (const key of Object.keys(body)) {
    if (!CREATE_KEYS[type].includes(key)) {
      throw badRequestError(`'${key}' is not accepted for source_type ${type}`);
    }
  }
  if (body.title !== undefined && typeof body.title !== 'string') {
    throw badRequestError("'title' must be a string");
  }
  if (type === 'url') {
    if (typeof body.url !== 'string' || !body.url.trim()) {
      throw badRequestError("'url' must be a non-empty string");
    }
    return {
      source_type: 'url',
      url: body.url.trim(),
      title: body.title as string | undefined,
      tags: body.tags,
    };
  }
  if (typeof body.title !== 'string' || !cleanTitle(body.title)) {
    throw badRequestError("'title' must be a non-empty string");
  }
  if (type === 'text') {
    if (typeof body.content !== 'string') {
      throw badRequestError("'content' must be a string");
    }
    return {
      source_type: 'text',
      title: body.title,
      content: body.content,
      tags: body.tags,
    };
  }
  if (!Array.isArray(body.pairs)) {
    throw badRequestError("'pairs' must be an array of { question, answer }");
  }
  return {
    source_type: 'faq',
    title: body.title,
    pairs: body.pairs,
    tags: body.tags,
  };
}

/**
 * Cria o documento `pending`. Mesmo conteúdo já existente na conta → 409
 * `duplicate_content` com o existente (o painel faz igual). Devolve o
 * documento relido ou, se a releitura falhar depois de gravar, só o
 * `WrittenRef` com o id (Q-22); a rota agenda a indexação pelo id.
 */
export async function createKnowledgeDocument(
  ctx: ServiceCtx,
  input: KnowledgeCreateInput
): Promise<KnowledgeDocument | WrittenRef> {
  const doc = await guardIngest(async () => {
    const tags = normalizeTags(input.tags);
    if (input.source_type === 'url') {
      const extracted = await extractUrlText(input.url);
      const host = new URL(extracted.finalUrl).hostname;
      return {
        title: cleanTitle(input.title) || cleanTitle(extracted.title) || host,
        content: extracted.text,
        sourceType: 'url' as const,
        sourceUrl: extracted.finalUrl.slice(0, 2048),
        mimeType: extracted.mimeType,
        tags,
      };
    }
    return {
      title: cleanTitle(input.title),
      content:
        input.source_type === 'faq'
          ? buildFaqText(normalizeFaqPairs(input.pairs))
          : cleanContent(input.content),
      sourceType: input.source_type,
      tags,
    };
  });

  const result = await insertKnowledgeDocument(
    ctx.db,
    ctx.accountId,
    auditUserIdOf(ctx.actor),
    doc
  );
  if (!result.ok) {
    if (result.reason === 'duplicate') {
      throw new ServiceError(
        'duplicate_content',
        'An identical document already exists in the knowledge base.',
        409,
        { existing: result.existing }
      );
    }
    if (result.reason === 'quota') {
      throw new ServiceError(
        'quota_exceeded',
        quotaMessage(result.quota),
        QUOTA_EXCEEDED_STATUS,
        quotaDetails(result.quota)
      );
    }
    throw internalError('knowledge insert failed');
  }

  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    action: 'ai.knowledge_created',
    resourceType: 'ai',
    resourceId: result.id,
    resourceLabel: doc.title,
    actor: toActivityActor(ctx.actor),
    metadata: { source_type: doc.sourceType },
  });
  // Gravado: a releitura não pode virar 500 (Q-22); a rota agenda a
  // indexação com o id de qualquer forma.
  return readAfterWrite('knowledge document', result.id, () =>
    loadDocument(ctx, result.id)
  );
}

// ------------------------------------------------------------
// Editar
// ------------------------------------------------------------

export interface KnowledgePatch {
  title?: string;
  content?: string;
  pairs?: unknown;
  tags?: unknown;
  is_enabled?: boolean;
}

const PATCH_KEYS = ['title', 'content', 'pairs', 'tags', 'is_enabled'];

export function parseKnowledgePatch(body: unknown): KnowledgePatch {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (!PATCH_KEYS.includes(key)) {
      throw badRequestError(`'${key}' is not a known field`);
    }
  }
  if (Object.keys(body).length === 0) {
    throw badRequestError(
      `Nothing to update: send at least one of ${PATCH_KEYS.join(', ')}`
    );
  }
  if (body.title !== undefined && typeof body.title !== 'string') {
    throw badRequestError("'title' must be a string");
  }
  if (body.content !== undefined && typeof body.content !== 'string') {
    throw badRequestError("'content' must be a string");
  }
  if (body.pairs !== undefined && !Array.isArray(body.pairs)) {
    throw badRequestError("'pairs' must be an array of { question, answer }");
  }
  if (body.is_enabled !== undefined && typeof body.is_enabled !== 'boolean') {
    throw badRequestError("'is_enabled' must be a boolean");
  }
  return body as KnowledgePatch;
}

/**
 * `PATCH /knowledge/documents/{id}`. Etiquetas e `is_enabled` valem na
 * hora, sem reindexar; título ou texto diferentes voltam o documento a
 * `pending` (o título vai em cada trecho, D-12). Texto igual (mesmo hash)
 * não reindexa. `pairs` só em `faq`; `content` não em `faq`.
 */
export async function updateKnowledgeDocument(
  ctx: ServiceCtx,
  input: { id: string; patch: KnowledgePatch }
): Promise<{ document: KnowledgeDocument; reindex: boolean }> {
  if (!isUuid(input.id)) throw notFound('Document');
  const { data: current, error: loadErr } = await ctx.db
    .from('ai_knowledge_documents')
    .select('id, title, source_type, content_hash')
    .eq('account_id', ctx.accountId)
    .eq('id', input.id)
    .maybeSingle();
  if (loadErr) throw internalError('knowledge load failed', loadErr);
  if (!current) throw notFound('Document');
  const cur = current as {
    id: string;
    title: string;
    source_type: SourceType;
    content_hash: string | null;
  };
  const { patch } = input;
  const isFaq = cur.source_type === 'faq';
  if (patch.pairs !== undefined && !isFaq) {
    throw badRequestError(
      "'pairs' only applies to question/answer (faq) documents"
    );
  }
  if (patch.content !== undefined && isFaq) {
    throw badRequestError(
      "'content' does not apply to a faq document: send 'pairs'"
    );
  }

  const update: Record<string, unknown> = {};
  let reindex = false;
  await guardIngest(() => {
    if (patch.title !== undefined) {
      const title = cleanTitle(patch.title);
      if (!title) throw badRequestError("'title' cannot be empty");
      if (title !== cur.title) {
        update.title = title;
        reindex = true;
      }
    }
    if (patch.content !== undefined || patch.pairs !== undefined) {
      const content = isFaq
        ? buildFaqText(normalizeFaqPairs(patch.pairs))
        : cleanContent(patch.content);
      const hash = hashContent(content);
      if (hash !== cur.content_hash) {
        update.content = content;
        update.content_hash = hash;
        update.char_count = content.length;
        reindex = true;
      }
    }
    if (patch.tags !== undefined) update.tags = normalizeTags(patch.tags);
    if (patch.is_enabled !== undefined) update.is_enabled = patch.is_enabled;
  });

  if (Object.keys(update).length > 0) {
    if (reindex) {
      update.status = 'pending';
      update.index_attempts = 0;
      update.index_error = null;
      update.index_started_at = null;
    }
    const { data: updated, error } = await ctx.db
      .from('ai_knowledge_documents')
      .update(update)
      .eq('account_id', ctx.accountId)
      .eq('id', input.id)
      .select('id');
    if (error) throw internalError('knowledge update failed', error);
    if (!updated || (updated as unknown[]).length === 0) {
      throw notFound('Document');
    }
    await recordActivity(ctx.db, {
      accountId: ctx.accountId,
      action: 'ai.knowledge_updated',
      resourceType: 'ai',
      resourceId: input.id,
      resourceLabel: (update.title as string | undefined) ?? cur.title,
      actor: toActivityActor(ctx.actor),
      metadata: {
        fields: Object.keys(patch),
        reindexed: reindex,
        ...(patch.is_enabled !== undefined
          ? { is_enabled: patch.is_enabled }
          : {}),
      },
    });
  }

  return {
    document: await loadDocument(ctx, input.id),
    reindex,
  };
}

// ------------------------------------------------------------
// Excluir
// ------------------------------------------------------------

/** Trechos vão em cascata; a trigger da 103 devolve o contador do plano. */
export async function deleteKnowledgeDocument(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<{ id: string; deleted: true }> {
  if (!isUuid(input.id)) throw notFound('Document');
  const { data, error } = await ctx.db
    .from('ai_knowledge_documents')
    .delete()
    .eq('account_id', ctx.accountId)
    .eq('id', input.id)
    .select('id, title');
  if (error) throw internalError('knowledge delete failed', error);
  const row = ((data ?? []) as { id: string; title: string }[])[0];
  if (!row) throw notFound('Document');
  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    action: 'ai.knowledge_deleted',
    resourceType: 'ai',
    resourceId: row.id,
    resourceLabel: row.title,
    actor: toActivityActor(ctx.actor),
  });
  return { id: row.id, deleted: true };
}

// ------------------------------------------------------------
// Reindexar
// ------------------------------------------------------------

/**
 * Volta UM documento a `pending` (tentativas zeradas); a rota agenda a
 * indexação. Recusa (409 `invalid_state`) o que está indexando agora —
 * duas indexações intercalariam o DELETE/INSERT dos trechos —, salvo o
 * órfão parado há mais de `INDEXING_STALE_MINUTES`. Chave de embeddings
 * guardada mas ilegível → 409 `not_configured` (o painel avisa em vez de
 * indexar só por palavras e dizer que deu certo). Sem chave nenhuma a
 * indexação é só por palavras, como no painel.
 */
export async function reindexKnowledgeDocument(
  ctx: ServiceCtx,
  input: { id: string },
  now: Date = new Date()
): Promise<{ id: string; status: 'pending' }> {
  if (!isUuid(input.id)) throw notFound('Document');
  const { data, error } = await ctx.db
    .from('ai_knowledge_documents')
    .select('id, status, index_started_at')
    .eq('account_id', ctx.accountId)
    .eq('id', input.id)
    .maybeSingle();
  if (error) throw internalError('knowledge load failed', error);
  if (!data) throw notFound('Document');
  const doc = data as {
    id: string;
    status: string;
    index_started_at: string | null;
  };
  const cutoff = now.getTime() - INDEXING_STALE_MINUTES * 60_000;
  const startedAt = doc.index_started_at
    ? Date.parse(doc.index_started_at)
    : NaN;
  if (
    doc.status === 'indexing' &&
    (Number.isNaN(startedAt) || startedAt >= cutoff)
  ) {
    throw invalidState(
      'The document is being indexed right now. Try again later.'
    );
  }

  const { corrupt } = await loadEmbeddingsTarget(ctx.db, ctx.accountId);
  if (corrupt) {
    throw notConfigured(
      'The stored embeddings key could not be read. Re-enter it in the dashboard; nothing was reindexed.'
    );
  }

  // Condicional ao estado lido: se outra indexação começou entre a
  // leitura e aqui, nada muda e o cliente recebe 409.
  let q = ctx.db
    .from('ai_knowledge_documents')
    .update({
      status: 'pending',
      index_attempts: 0,
      index_error: null,
      index_started_at: null,
    })
    .eq('account_id', ctx.accountId)
    .eq('id', input.id)
    .eq('status', doc.status);
  if (doc.index_started_at) q = q.eq('index_started_at', doc.index_started_at);
  const { data: updated, error: upErr } = await q.select('id');
  if (upErr) throw internalError('knowledge reindex failed', upErr);
  if (!updated || (updated as unknown[]).length === 0) {
    throw invalidState('The document changed while queuing. Try again.');
  }
  return { id: input.id, status: 'pending' };
}

// ------------------------------------------------------------
// Busca (teste de recuperação)
// ------------------------------------------------------------

export const KNOWLEDGE_SEARCH_QUERY_MAX_CHARS = 2000;

export interface KnowledgeSearchInput {
  query: string;
  max_distance?: number;
}

export function parseKnowledgeSearch(body: unknown): KnowledgeSearchInput {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (key !== 'query' && key !== 'max_distance') {
      throw badRequestError(`'${key}' is not a known field`);
    }
  }
  const q = typeof body.query === 'string' ? body.query.trim() : '';
  if (!q) throw badRequestError("'query' must be a non-empty string");
  if (q.length > KNOWLEDGE_SEARCH_QUERY_MAX_CHARS) {
    throw badRequestError(
      `'query' is too long (at most ${KNOWLEDGE_SEARCH_QUERY_MAX_CHARS} characters)`
    );
  }
  const input: KnowledgeSearchInput = { query: q };
  if (body.max_distance !== undefined) {
    const v = body.max_distance;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 2) {
      throw badRequestError("'max_distance' must be a number between 0 and 2");
    }
    input.max_distance = v;
  }
  return input;
}

export interface KnowledgeSearchResult {
  search_failed: boolean;
  used_embedding: boolean;
  embedding_failed: boolean;
  knowledge_empty: boolean;
  embeddings_key_unreadable: boolean;
  lexical_query: string;
  max_distance: number;
  hits: {
    chunk_id: string;
    document_id: string | null;
    title: string | null;
    heading: string | null;
    content: string;
    distance: number | null;
    lexical_rank: number | null;
    score: number;
    origin: string;
  }[];
}

/**
 * A mesma recuperação que o agente faz para uma mensagem de cliente
 * (RPC híbrida, mesmo top-k e limiar), sem LLM. Gasta um embedding na
 * chave da conta quando há uma: a rota cobra o balde `publicApiConfig`.
 */
export async function searchKnowledgeBase(
  ctx: ServiceCtx,
  input: KnowledgeSearchInput
): Promise<KnowledgeSearchResult> {
  const query = buildRetrievalQuery([{ role: 'user', content: input.query }]);
  const maxDistance = input.max_distance ?? KNOWLEDGE_MAX_DISTANCE;
  const { target, corrupt } = await loadEmbeddingsTarget(ctx.db, ctx.accountId);
  const search = await searchKnowledge(
    ctx.db,
    ctx.accountId,
    { embeddingsTarget: target },
    query,
    { k: KNOWLEDGE_TOP_K, maxDistance }
  );
  return {
    search_failed: search.searchFailed,
    used_embedding: search.usedEmbedding,
    embedding_failed: search.embeddingFailed,
    knowledge_empty: search.knowledgeEmpty,
    embeddings_key_unreadable: corrupt,
    lexical_query: buildLexicalQuery(query),
    max_distance: maxDistance,
    hits: search.hits.map((h) => ({
      chunk_id: h.chunkId,
      document_id: h.documentId,
      title: h.title,
      heading: h.heading,
      content: h.content,
      distance: h.distance,
      lexical_rank: h.lexicalRank,
      score: h.score,
      origin: h.origin,
    })),
  };
}
