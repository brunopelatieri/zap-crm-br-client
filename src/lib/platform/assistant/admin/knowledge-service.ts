// ============================================================
// Base de conhecimento do PRODUTO, lado do console (SPEC 091 A-7, §5.1,
// §5.3). Documentos de texto, perguntas e respostas, URL ou arquivo, como a
// base por conta da SPEC 089 (a ingestão é a mesma: `src/lib/ai/ingest/`),
// sobre `platform_kb_documents`.
//
//   * `audience`: `['all']` ou uma lista de `plans.code`. Só entra na
//     resposta do assistente de uma conta cujo plano está na lista (filtro
//     da RPC `match_platform_kb_hybrid`).
//   * Sem conta e sem quota: a base do produto não pertence a inquilino.
//   * A indexação roda fora da requisição: o serviço devolve QUAIS ids
//     indexar e a rota agenda (`after()` é coisa de rota); o que passar do
//     lote fica `pending` para a varredura do cron.
//   * Erro em inglês com `code` estável; a tela traduz.
//   * Auditoria: id, título, tipo e nomes de campo; nunca o texto.
// ============================================================

import { KNOWLEDGE_MAX_DISTANCE, KNOWLEDGE_TOP_K } from '@/lib/ai/defaults';
import {
  cleanContent,
  cleanTitle,
  normalizeTags,
  type SourceType,
} from '@/lib/ai/ingest/documents';
import { IngestError } from '@/lib/ai/ingest/errors';
import { extractFileText } from '@/lib/ai/ingest/extract-file';
import { extractUrlText } from '@/lib/ai/ingest/extract-url';
import {
  buildFaqText,
  normalizeFaqPairs,
  parseFaqText,
} from '@/lib/ai/ingest/faq';
import { hashContent } from '@/lib/ai/ingest/indexer';
import { INDEXING_STALE_MINUTES, MAX_FILE_BYTES } from '@/lib/ai/ingest/limits';
import {
  normalizePlanCode,
  PLATFORM_KB_DOCUMENTS_TABLE,
  platformKnowledgeStore,
} from '@/lib/ai/platform-store';
import { buildLexicalQuery, buildRetrievalQuery } from '@/lib/ai/query';
import { isUuid } from '@/lib/api/uuid';
import { writePlatformAudit } from '@/lib/platform/audit';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import { loadPlatformEmbeddingsTarget } from '../config';
import { isPlainObject, type AssistantAdminCtx } from './context';
import { PLATFORM_AUDIENCE_MAX_PLANS } from './shared';
import {
  auditUrlParts,
  isUrlHostAllowed,
  URL_ALLOWLIST_ENV,
} from './url-allowlist';

const SUMMARY_COLUMNS =
  'id, title, source_type, source_name, source_url, mime_type, status, ' +
  'index_error, chunk_count, char_count, is_enabled, tags, audience, ' +
  'indexed_at, created_at, updated_at';

/** A base do produto é pequena (dezenas de guias): a lista não pagina. */
export const PLATFORM_KB_LIST_LIMIT = 500;
export const PLATFORM_KB_SEARCH_QUERY_MAX_CHARS = 2000;

export interface PlatformKbDocumentSummary {
  id: string;
  title: string;
  source_type: SourceType;
  source_name: string | null;
  source_url: string | null;
  mime_type: string | null;
  /** pending | indexing | ready | error */
  status: string;
  index_error: string | null;
  chunk_count: number | null;
  char_count: number | null;
  is_enabled: boolean;
  tags: string[];
  /** `['all']` ou lista de `plans.code`. */
  audience: string[];
  indexed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlatformKbDocument extends PlatformKbDocumentSummary {
  content: string;
  pairs?: { question: string; answer: string }[];
}

function toSummary(row: Record<string, unknown>): PlatformKbDocumentSummary {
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
    audience: (row.audience as string[] | null) ?? ['all'],
    indexed_at: (row.indexed_at as string | null) ?? null,
    created_at: row.created_at as string,
    updated_at: row.updated_at as string,
  };
}

/** `IngestError` → falha do console, com os códigos estáveis da SPEC 089. */
export function ingestFail(err: IngestError): ReturnType<typeof fail> {
  if (err.code === 'invalid_input' || err.code === 'faq_invalid') {
    return fail(400, 'bad_request', err.message, { reason: err.code });
  }
  if (err.code === 'url_blocked') {
    return fail(
      400,
      'unsafe_url',
      'That address is internal, private or not allowed.'
    );
  }
  return fail(err.status, err.code, err.message);
}

async function guardIngest<T>(
  run: () => Promise<T> | T
): Promise<ConsoleResult<T>> {
  try {
    return { ok: true, data: await run() };
  } catch (err) {
    if (err instanceof IngestError) return ingestFail(err);
    throw err;
  }
}

// ------------------------------------------------------------
// Público (`audience`)
// ------------------------------------------------------------

/**
 * Normaliza o público: `'all'`, `['all']` ou ausente = todo plano; senão uma
 * lista de 1 a 50 códigos de plano distintos. Espelha o CHECK da 115 (`all`
 * não se mistura com códigos). Puro: não confere se o plano existe.
 */
export function parseAudience(raw: unknown): ConsoleResult<string[]> {
  if (raw === undefined || raw === null || raw === 'all') {
    return { ok: true, data: ['all'] };
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    return fail(
      400,
      'invalid_audience',
      "'audience' must be 'all' or a non-empty list of plan codes"
    );
  }
  if (raw.length === 1 && raw[0] === 'all') return { ok: true, data: ['all'] };
  const seen = new Set<string>();
  for (const item of raw) {
    const code = typeof item === 'string' ? normalizePlanCode(item) : null;
    if (!code || code.toLowerCase() === 'all') {
      return fail(
        400,
        'invalid_audience',
        "'audience' must be 'all' or a list of plan codes (cannot mix 'all' with codes)"
      );
    }
    seen.add(code);
  }
  if (seen.size > PLATFORM_AUDIENCE_MAX_PLANS) {
    return fail(
      400,
      'invalid_audience',
      `'audience' accepts at most ${PLATFORM_AUDIENCE_MAX_PLANS} plans`
    );
  }
  return { ok: true, data: [...seen] };
}

/** Todo código da lista existe em `plans`: typo no público esconderia o guia em silêncio. */
async function assertPlansExist(
  ctx: AssistantAdminCtx,
  audience: string[]
): Promise<ConsoleResult<null>> {
  if (audience.length === 1 && audience[0] === 'all') {
    return { ok: true, data: null };
  }
  const { data, error } = await ctx.db
    .from('plans')
    .select('code')
    .in('code', audience);
  if (error) {
    return fail(500, 'internal_error', 'Failed to check the plan codes');
  }
  const found = new Set(
    ((data ?? []) as { code: string }[]).map((p) => p.code)
  );
  const missing = audience.filter((c) => !found.has(c));
  if (missing.length > 0) {
    return fail(
      400,
      'unknown_plan',
      `Unknown plan code: ${missing.join(', ')}`,
      {
        plans: missing,
      }
    );
  }
  return { ok: true, data: null };
}

// ------------------------------------------------------------
// Leitura
// ------------------------------------------------------------

export async function listPlatformDocuments(
  ctx: AssistantAdminCtx
): Promise<ConsoleResult<{ documents: PlatformKbDocumentSummary[] }>> {
  const { data, error } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .select(SUMMARY_COLUMNS)
    .order('updated_at', { ascending: false })
    .limit(PLATFORM_KB_LIST_LIMIT);
  if (error) return fail(500, 'internal_error', 'Failed to load the documents');
  return {
    ok: true,
    data: {
      documents: ((data ?? []) as unknown as Record<string, unknown>[]).map(
        toSummary
      ),
    },
  };
}

async function loadDocument(
  ctx: AssistantAdminCtx,
  id: string
): Promise<ConsoleResult<PlatformKbDocument>> {
  if (!isUuid(id)) return fail(404, 'not_found', 'Document not found');
  const { data, error } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .select(`${SUMMARY_COLUMNS}, content`)
    .eq('id', id)
    .maybeSingle();
  if (error) return fail(500, 'internal_error', 'Failed to load the document');
  if (!data) return fail(404, 'not_found', 'Document not found');
  const row = data as unknown as Record<string, unknown>;
  const doc: PlatformKbDocument = {
    ...toSummary(row),
    content: (row.content as string) ?? '',
  };
  return {
    ok: true,
    data:
      doc.source_type === 'faq'
        ? { ...doc, pairs: parseFaqText(doc.content) }
        : doc,
  };
}

export function getPlatformDocument(
  ctx: AssistantAdminCtx,
  input: { id: string }
): Promise<ConsoleResult<PlatformKbDocument>> {
  return loadDocument(ctx, input.id);
}

// ------------------------------------------------------------
// Criar
// ------------------------------------------------------------

export type PlatformKbCreateInput =
  | {
      source_type: 'text';
      title: string;
      content: string;
      tags?: unknown;
      audience?: unknown;
    }
  | {
      source_type: 'faq';
      title: string;
      pairs: unknown;
      tags?: unknown;
      audience?: unknown;
    }
  | {
      source_type: 'url';
      url: string;
      title?: string;
      tags?: unknown;
      audience?: unknown;
    };

const CREATE_KEYS: Record<PlatformKbCreateInput['source_type'], string[]> = {
  text: ['source_type', 'title', 'content', 'tags', 'audience'],
  faq: ['source_type', 'title', 'pairs', 'tags', 'audience'],
  url: ['source_type', 'url', 'title', 'tags', 'audience'],
};

/** Corpo do `POST` JSON, fechado por `source_type`. Arquivo entra pelo upload. */
export function parsePlatformKbCreate(
  body: unknown
): ConsoleResult<PlatformKbCreateInput> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  const type = body.source_type;
  if (type === 'file') {
    return fail(
      400,
      'bad_request',
      "'source_type' file is not accepted here: use the upload endpoint"
    );
  }
  if (type !== 'text' && type !== 'faq' && type !== 'url') {
    return fail(
      400,
      'bad_request',
      "'source_type' must be one of: text, faq, url"
    );
  }
  for (const key of Object.keys(body)) {
    if (!CREATE_KEYS[type].includes(key)) {
      return fail(
        400,
        'bad_request',
        `'${key}' is not accepted for source_type ${type}`
      );
    }
  }
  if (body.title !== undefined && typeof body.title !== 'string') {
    return fail(400, 'bad_request', "'title' must be a string");
  }
  if (type === 'url') {
    if (typeof body.url !== 'string' || !body.url.trim()) {
      return fail(400, 'bad_request', "'url' must be a non-empty string");
    }
    return {
      ok: true,
      data: {
        source_type: 'url',
        url: body.url.trim(),
        title: body.title as string | undefined,
        tags: body.tags,
        audience: body.audience,
      },
    };
  }
  if (typeof body.title !== 'string' || !cleanTitle(body.title)) {
    return fail(400, 'bad_request', "'title' must be a non-empty string");
  }
  if (type === 'text') {
    if (typeof body.content !== 'string') {
      return fail(400, 'bad_request', "'content' must be a string");
    }
    return {
      ok: true,
      data: {
        source_type: 'text',
        title: body.title,
        content: body.content,
        tags: body.tags,
        audience: body.audience,
      },
    };
  }
  if (!Array.isArray(body.pairs)) {
    return fail(
      400,
      'bad_request',
      "'pairs' must be an array of { question, answer }"
    );
  }
  return {
    ok: true,
    data: {
      source_type: 'faq',
      title: body.title,
      pairs: body.pairs,
      tags: body.tags,
      audience: body.audience,
    },
  };
}

interface NewPlatformDocument {
  title: string;
  content: string;
  sourceType: SourceType;
  sourceName?: string | null;
  sourceUrl?: string | null;
  mimeType?: string | null;
  tags: string[];
  audience: string[];
}

async function insertDocument(
  ctx: AssistantAdminCtx,
  doc: NewPlatformDocument
): Promise<ConsoleResult<{ id: string; status: 'pending' }>> {
  const hash = hashContent(doc.content);
  const { data: existing } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .select('id, title')
    .eq('content_hash', hash)
    .limit(1)
    .maybeSingle();
  if (existing) {
    return fail(
      409,
      'duplicate_content',
      'An identical document already exists in the knowledge base.',
      {
        existing: {
          id: (existing as { id: string }).id,
          title: (existing as { title: string }).title,
        },
      }
    );
  }

  // F4B-8: teto de quantidade. A listagem já trunca em PLATFORM_KB_LIST_LIMIT,
  // então um documento além dele ficaria invisível no console e na API.
  const { count, error: countErr } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .select('id', { count: 'exact', head: true });
  if (countErr) {
    console.error(
      '[platform knowledge] count failed (code',
      countErr.code ?? 'unknown',
      ')'
    );
    return fail(500, 'internal_error', 'Failed to save the document');
  }
  if ((count ?? 0) >= PLATFORM_KB_LIST_LIMIT) {
    return fail(
      409,
      'document_limit_reached',
      `The knowledge base holds at most ${PLATFORM_KB_LIST_LIMIT} documents. Delete one first.`
    );
  }

  const { data, error } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .insert({
      created_by: ctx.userId,
      title: doc.title,
      content: doc.content,
      source_type: doc.sourceType,
      source_name: doc.sourceName ?? null,
      source_url: doc.sourceUrl ?? null,
      mime_type: doc.mimeType ?? null,
      tags: doc.tags,
      audience: doc.audience,
      status: 'pending',
      index_attempts: 0,
      char_count: doc.content.length,
      content_hash: hash,
    })
    .select('id')
    .single();
  if (error || !data) {
    console.error(
      '[platform knowledge] insert failed (code',
      error?.code ?? 'unknown',
      ')'
    );
    return fail(500, 'internal_error', 'Failed to save the document');
  }
  const id = (data as { id: string }).id;
  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.document.create',
    payload: {
      documentId: id,
      title: doc.title,
      sourceType: doc.sourceType,
      audience: doc.audience,
      // F4B-4: que endereço o servidor buscou (host e caminho, sem query).
      ...(doc.sourceUrl ? auditUrlParts(doc.sourceUrl) : null),
    },
  });
  return { ok: true, data: { id, status: 'pending' } };
}

/** Cria o documento `pending`; a rota agenda a indexação com o id devolvido. */
export async function createPlatformDocument(
  ctx: AssistantAdminCtx,
  input: PlatformKbCreateInput
): Promise<ConsoleResult<{ id: string; status: 'pending' }>> {
  const audience = parseAudience(input.audience);
  if (!audience.ok) return audience;
  const plans = await assertPlansExist(ctx, audience.data);
  if (!plans.ok) return plans;

  if (input.source_type === 'url' && ctx.urlHostAllowlist?.length === 0) {
    const discarded = ctx.urlHostAllowlistDiscarded ?? [];
    if (discarded.length > 0) {
      // A variável está preenchida, mas nenhuma entrada vale: o erro de
      // digitação é do operador, não "falta configurar".
      console.warn(
        '[platform knowledge] url import refused (allowlist has no valid host)',
        { actor: ctx.actor, discarded }
      );
      return fail(
        400,
        'url_host_not_allowed',
        `Importing a URL through the platform API is off: ${URL_ALLOWLIST_ENV} is set on the server but has no valid host. Entries are bare host names (docs.example.com), without scheme, port or path; internationalized names go in punycode (xn--...).`
      );
    }
    console.warn('[platform knowledge] url import refused (no allowlist)', {
      actor: ctx.actor,
    });
    return fail(
      400,
      'url_host_not_allowed',
      `Importing a URL through the platform API is off: set ${URL_ALLOWLIST_ENV} on the server.`
    );
  }

  if (
    input.source_type === 'url' &&
    (ctx.urlHostAllowlist?.length ?? 0) > 0 &&
    (ctx.urlHostAllowlistDiscarded?.length ?? 0) > 0
  ) {
    // Entrada com erro de digitação some em silêncio: avise (sem segredo).
    console.warn(
      '[platform knowledge] allowlist entries discarded as invalid',
      {
        actor: ctx.actor,
        discarded: ctx.urlHostAllowlistDiscarded,
      }
    );
  }

  let refusedHost: string | null = null;
  const prepared = await guardIngest(async () => {
    const tags = normalizeTags(input.tags);
    if (input.source_type === 'url') {
      const allowlist = ctx.urlHostAllowlist;
      const extracted = await extractUrlText(
        input.url,
        undefined,
        allowlist
          ? {
              // B-3: pela API só https na porta 443 (o console não passa por aqui).
              httpsOnly: true,
              allowHost: (host) => {
                const allowed = isUrlHostAllowed(host, allowlist);
                // O host recusado (talvez de um salto) vai ao log.
                if (!allowed) refusedHost = host;
                return allowed;
              },
            }
          : {}
      );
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
  if (!prepared.ok) {
    if (
      input.source_type === 'url' &&
      prepared.code === 'url_host_not_allowed'
    ) {
      // Recusa sem query nem caminho (F4B-4): o host basta para investigar.
      console.warn('[platform knowledge] url import refused (host)', {
        actor: ctx.actor,
        host: refusedHost,
        firstHost: auditUrlParts(input.url)?.sourceHost ?? null,
      });
    }
    return prepared;
  }
  return insertDocument(ctx, { ...prepared.data, audience: audience.data });
}

/** Documento a partir de um arquivo enviado (PDF, DOCX, TXT, MD, CSV): só o texto é guardado. */
export async function createPlatformDocumentFromFile(
  ctx: AssistantAdminCtx,
  input: {
    name: string;
    bytes: Uint8Array;
    title?: string;
    tags?: unknown;
    audience?: unknown;
  }
): Promise<ConsoleResult<{ id: string; status: 'pending' }>> {
  if (input.bytes.length === 0) {
    return fail(400, 'bad_request', 'file is required');
  }
  if (input.bytes.length > MAX_FILE_BYTES) {
    return fail(413, 'file_too_large', 'The file is larger than 10 MB.');
  }
  const audience = parseAudience(input.audience);
  if (!audience.ok) return audience;
  const plans = await assertPlansExist(ctx, audience.data);
  if (!plans.ok) return plans;

  const prepared = await guardIngest(async () => {
    const tags = normalizeTags(input.tags);
    const extracted = await extractFileText({
      name: input.name,
      bytes: input.bytes,
    });
    const title =
      cleanTitle(input.title) ||
      cleanTitle(extracted.title) ||
      cleanTitle(input.name) ||
      'Document';
    return {
      title,
      content: extracted.text,
      sourceType: 'file' as const,
      sourceName: input.name.slice(0, 255),
      mimeType: extracted.mimeType,
      tags,
    };
  });
  if (!prepared.ok) return prepared;
  return insertDocument(ctx, { ...prepared.data, audience: audience.data });
}

// ------------------------------------------------------------
// Editar
// ------------------------------------------------------------

export interface PlatformKbPatch {
  title?: string;
  content?: string;
  pairs?: unknown;
  tags?: unknown;
  is_enabled?: boolean;
  audience?: unknown;
}

const PATCH_KEYS = [
  'title',
  'content',
  'pairs',
  'tags',
  'is_enabled',
  'audience',
] as const;

export function parsePlatformKbPatch(
  body: unknown
): ConsoleResult<PlatformKbPatch> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (!(PATCH_KEYS as readonly string[]).includes(key)) {
      return fail(400, 'bad_request', `'${key}' is not a known field`);
    }
  }
  if (Object.keys(body).length === 0) {
    return fail(
      400,
      'bad_request',
      `Nothing to update: send at least one of ${PATCH_KEYS.join(', ')}`
    );
  }
  if (body.title !== undefined && typeof body.title !== 'string') {
    return fail(400, 'bad_request', "'title' must be a string");
  }
  if (body.content !== undefined && typeof body.content !== 'string') {
    return fail(400, 'bad_request', "'content' must be a string");
  }
  if (body.pairs !== undefined && !Array.isArray(body.pairs)) {
    return fail(
      400,
      'bad_request',
      "'pairs' must be an array of { question, answer }"
    );
  }
  if (body.is_enabled !== undefined && typeof body.is_enabled !== 'boolean') {
    return fail(400, 'bad_request', "'is_enabled' must be a boolean");
  }
  return { ok: true, data: body as PlatformKbPatch };
}

/**
 * Título ou texto diferentes voltam o documento a `pending` (o título vai em
 * cada trecho). Etiquetas, público e `is_enabled` valem na hora, sem
 * reindexar (o filtro de público e o `is_enabled` são da RPC, na busca).
 */
export async function updatePlatformDocument(
  ctx: AssistantAdminCtx,
  input: { id: string; patch: PlatformKbPatch }
): Promise<ConsoleResult<{ document: PlatformKbDocument; reindex: boolean }>> {
  if (!isUuid(input.id)) return fail(404, 'not_found', 'Document not found');
  const { data: current, error: loadErr } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .select('id, title, source_type, content_hash')
    .eq('id', input.id)
    .maybeSingle();
  if (loadErr) {
    return fail(500, 'internal_error', 'Failed to load the document');
  }
  if (!current) return fail(404, 'not_found', 'Document not found');
  const cur = current as {
    id: string;
    title: string;
    source_type: SourceType;
    content_hash: string | null;
  };
  const { patch } = input;
  const isFaq = cur.source_type === 'faq';
  if (patch.pairs !== undefined && !isFaq) {
    return fail(
      400,
      'bad_request',
      "'pairs' only applies to question/answer (faq) documents"
    );
  }
  if (patch.content !== undefined && isFaq) {
    return fail(
      400,
      'bad_request',
      "'content' does not apply to a faq document: send 'pairs'"
    );
  }

  const update: Record<string, unknown> = {};
  let reindex = false;
  const prepared = await guardIngest(() => {
    if (patch.title !== undefined) {
      const title = cleanTitle(patch.title);
      if (!title) {
        throw new IngestError('invalid_input', "'title' cannot be empty");
      }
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
  if (!prepared.ok) return prepared;

  if (patch.audience !== undefined) {
    const audience = parseAudience(patch.audience);
    if (!audience.ok) return audience;
    const plans = await assertPlansExist(ctx, audience.data);
    if (!plans.ok) return plans;
    update.audience = audience.data;
  }

  if (Object.keys(update).length > 0) {
    if (reindex) {
      update.status = 'pending';
      update.index_attempts = 0;
      update.index_error = null;
      update.index_started_at = null;
    }
    const { data: updated, error } = await ctx.db
      .from(PLATFORM_KB_DOCUMENTS_TABLE)
      .update(update)
      .eq('id', input.id)
      .select('id');
    if (error) {
      return fail(500, 'internal_error', 'Failed to update the document');
    }
    if (!updated || (updated as unknown[]).length === 0) {
      return fail(404, 'not_found', 'Document not found');
    }
    await writePlatformAudit(ctx.db, {
      actor: ctx.actor,
      action: 'assistant.document.update',
      payload: {
        documentId: input.id,
        title: (update.title as string | undefined) ?? cur.title,
        fields: Object.keys(patch),
        reindexed: reindex,
        ...(patch.is_enabled !== undefined
          ? { isEnabled: patch.is_enabled }
          : {}),
        ...(update.audience ? { audience: update.audience } : {}),
      },
    });
  }

  const document = await loadDocument(ctx, input.id);
  if (!document.ok) return document;
  return { ok: true, data: { document: document.data, reindex } };
}

// ------------------------------------------------------------
// Excluir
// ------------------------------------------------------------

/** Apaga SÓ documento da base do assistente (trechos em cascata). */
export async function deletePlatformDocument(
  ctx: AssistantAdminCtx,
  input: { id: string }
): Promise<ConsoleResult<{ id: string; deleted: true }>> {
  if (!isUuid(input.id)) return fail(404, 'not_found', 'Document not found');
  const { data, error } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .delete()
    .eq('id', input.id)
    .select('id, title');
  if (error) {
    return fail(500, 'internal_error', 'Failed to delete the document');
  }
  const row = ((data ?? []) as { id: string; title: string }[])[0];
  if (!row) return fail(404, 'not_found', 'Document not found');
  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.document.delete',
    payload: { documentId: row.id, title: row.title },
  });
  return { ok: true, data: { id: row.id, deleted: true } };
}

// ------------------------------------------------------------
// Reindexar
// ------------------------------------------------------------

function isBeingIndexed(
  doc: { status: string; index_started_at: string | null },
  now: Date
): boolean {
  if (doc.status !== 'indexing') return false;
  const startedAt = doc.index_started_at
    ? Date.parse(doc.index_started_at)
    : NaN;
  const cutoff = now.getTime() - INDEXING_STALE_MINUTES * 60_000;
  return Number.isNaN(startedAt) || startedAt >= cutoff;
}

/** Chave de embeddings guardada mas ilegível: não indexa "só por palavras" fingindo sucesso. */
async function embeddingsReadable(
  ctx: AssistantAdminCtx
): Promise<ConsoleResult<null>> {
  const { corrupt } = await loadPlatformEmbeddingsTarget(ctx.db);
  if (corrupt) {
    return fail(
      409,
      'not_configured',
      'The stored embeddings key could not be read. Re-enter it; nothing was reindexed.'
    );
  }
  return { ok: true, data: null };
}

/** Volta UM documento a `pending`; a rota agenda a indexação. */
export async function reindexPlatformDocument(
  ctx: AssistantAdminCtx,
  input: { id: string },
  now: Date = new Date()
): Promise<ConsoleResult<{ id: string; status: 'pending' }>> {
  if (!isUuid(input.id)) return fail(404, 'not_found', 'Document not found');
  const { data, error } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .select('id, status, index_started_at')
    .eq('id', input.id)
    .maybeSingle();
  if (error) {
    return fail(500, 'internal_error', 'Failed to load the document');
  }
  if (!data) return fail(404, 'not_found', 'Document not found');
  const doc = data as {
    id: string;
    status: string;
    index_started_at: string | null;
  };
  if (isBeingIndexed(doc, now)) {
    return fail(
      409,
      'invalid_state',
      'The document is being indexed right now. Try again later.'
    );
  }
  const readable = await embeddingsReadable(ctx);
  if (!readable.ok) return readable;

  // Condicional ao estado lido: se outra indexação começou entre a leitura e
  // aqui, nada muda e o cliente recebe 409.
  let q = ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .update({
      status: 'pending',
      index_attempts: 0,
      index_error: null,
      index_started_at: null,
    })
    .eq('id', input.id)
    .eq('status', doc.status);
  if (doc.index_started_at) q = q.eq('index_started_at', doc.index_started_at);
  const { data: updated, error: upErr } = await q.select('id');
  if (upErr) {
    return fail(500, 'internal_error', 'Failed to queue the document');
  }
  if (!updated || (updated as unknown[]).length === 0) {
    return fail(
      409,
      'invalid_state',
      'The document changed while queuing. Try again.'
    );
  }
  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.document.reindex',
    payload: { documentId: input.id },
  });
  return { ok: true, data: { id: input.id, status: 'pending' } };
}

/** Volta TODOS os documentos (menos os em indexação) a `pending`: troca de embeddings. */
export async function reindexAllPlatformDocuments(
  ctx: AssistantAdminCtx,
  now: Date = new Date()
): Promise<ConsoleResult<{ ids: string[] }>> {
  const readable = await embeddingsReadable(ctx);
  if (!readable.ok) return readable;
  const { data, error } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .select('id, status, index_started_at')
    .limit(PLATFORM_KB_LIST_LIMIT);
  if (error) {
    return fail(500, 'internal_error', 'Failed to load the documents');
  }
  const ids = (
    (data ?? []) as {
      id: string;
      status: string;
      index_started_at: string | null;
    }[]
  )
    .filter((d) => !isBeingIndexed(d, now))
    .map((d) => d.id);
  if (ids.length > 0) {
    const { error: upErr } = await ctx.db
      .from(PLATFORM_KB_DOCUMENTS_TABLE)
      .update({
        status: 'pending',
        index_attempts: 0,
        index_error: null,
        index_started_at: null,
      })
      .in('id', ids);
    if (upErr) {
      return fail(500, 'internal_error', 'Failed to queue the documents');
    }
  }
  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.document.reindex',
    payload: { all: true, count: ids.length },
  });
  return { ok: true, data: { ids } };
}

// ------------------------------------------------------------
// Teste de recuperação
// ------------------------------------------------------------

export interface PlatformKbSearchInput {
  query: string;
  /** `plans.code` simulado; ausente = só documentos `all`. */
  plan_code?: string | null;
  max_distance?: number;
  /**
   * Trechos a devolver, 1–20 (o teto da RPC). Ausente = `KNOWLEDGE_TOP_K`, o
   * que o assistente usa. Existe para medir a busca além do que vai ao prompt
   * (SPEC 093 §7.2, acerto em 20); não muda o assistente.
   */
  k?: number;
}

export const PLATFORM_KB_SEARCH_MAX_K = 20;
const KB_SEARCH_FIELDS = ['query', 'plan_code', 'max_distance', 'k'];

export function parsePlatformKbSearch(
  body: unknown
): ConsoleResult<PlatformKbSearchInput> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (!KB_SEARCH_FIELDS.includes(key)) {
      return fail(400, 'bad_request', `'${key}' is not a known field`);
    }
  }
  const q = typeof body.query === 'string' ? body.query.trim() : '';
  if (!q) return fail(400, 'bad_request', "'query' must be a non-empty string");
  if (q.length > PLATFORM_KB_SEARCH_QUERY_MAX_CHARS) {
    return fail(
      400,
      'bad_request',
      `'query' is too long (at most ${PLATFORM_KB_SEARCH_QUERY_MAX_CHARS} characters)`
    );
  }
  const input: PlatformKbSearchInput = { query: q };
  if (body.plan_code !== undefined && body.plan_code !== null) {
    const code =
      typeof body.plan_code === 'string'
        ? normalizePlanCode(body.plan_code)
        : null;
    if (!code) {
      return fail(
        400,
        'invalid_plan_code',
        "'plan_code' is not a valid plan code"
      );
    }
    input.plan_code = code;
  }
  if (body.max_distance !== undefined) {
    const v = body.max_distance;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 2) {
      return fail(
        400,
        'bad_request',
        "'max_distance' must be a number between 0 and 2"
      );
    }
    input.max_distance = v;
  }
  if (body.k !== undefined) {
    const k = body.k;
    if (
      typeof k !== 'number' ||
      !Number.isInteger(k) ||
      k < 1 ||
      k > PLATFORM_KB_SEARCH_MAX_K
    ) {
      return fail(
        400,
        'bad_request',
        `'k' must be an integer between 1 and ${PLATFORM_KB_SEARCH_MAX_K}`
      );
    }
    input.k = k;
  }
  return { ok: true, data: input };
}

export interface PlatformKbSearchResult {
  search_failed: boolean;
  used_embedding: boolean;
  embedding_failed: boolean;
  knowledge_empty: boolean;
  embeddings_key_unreadable: boolean;
  plan_code: string | null;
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
 * A mesma recuperação que o assistente faz para uma pergunta (RPC híbrida,
 * mesmo limiar e, sem `k`, mesmo top-k), sem LLM, para o público do plano escolhido. Gasta um
 * embedding na chave de embeddings da plataforma, quando há.
 */
export async function searchPlatformKnowledge(
  ctx: AssistantAdminCtx,
  input: PlatformKbSearchInput
): Promise<ConsoleResult<PlatformKbSearchResult>> {
  const query = buildRetrievalQuery([{ role: 'user', content: input.query }]);
  const maxDistance = input.max_distance ?? KNOWLEDGE_MAX_DISTANCE;
  const { target, corrupt } = await loadPlatformEmbeddingsTarget(ctx.db);
  const planCode = input.plan_code ?? null;
  const search = await platformKnowledgeStore(ctx.db).search(
    query,
    { embeddingsTarget: target },
    { k: input.k ?? KNOWLEDGE_TOP_K, maxDistance, planCode }
  );
  return {
    ok: true,
    data: {
      search_failed: search.searchFailed,
      used_embedding: search.usedEmbedding,
      embedding_failed: search.embeddingFailed,
      knowledge_empty: search.knowledgeEmpty,
      embeddings_key_unreadable: corrupt,
      plan_code: planCode,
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
    },
  };
}
