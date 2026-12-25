import type { SupabaseClient } from '@supabase/supabase-js';
import type { AiConfig, KnowledgeHit, KnowledgeHitOrigin } from './types';
import type { AgentScope } from './scope';
import { chunkDocument } from './chunk';
import { KNOWLEDGE_MAX_DISTANCE, KNOWLEDGE_TOP_K } from './defaults';
import { buildLexicalQuery } from './query';
import {
  EMBEDDINGS_PROVIDER_CONFIG,
  embedTexts,
  toVectorLiteral,
} from './embeddings';

// ============================================================
// KnowledgeStore (SPEC 091 A-2, §5.2): o MESMO motor de base de
// conhecimento da SPEC 089 (fatiamento D-12, embeddings D-4, recuperação
// híbrida D-10) sobre dois conjuntos de tabelas que nunca se misturam:
//
//   conta       ai_knowledge_*  + match_ai_knowledge_hybrid  (account-store.ts)
//   plataforma  platform_kb_*   + match_platform_kb_hybrid   (platform-store.ts)
//
// O código é reaproveitado, o dado não (A-1). Quem decide tabela, filtro de
// escopo e argumentos da RPC é o `KnowledgeBackend`, e só os dois arquivos
// acima montam um: o backend da conta é o ÚNICO lugar que conhece
// `account_id`; o da plataforma não recebe conta nenhuma.
// ============================================================

export interface IngestDoc {
  id: string;
  title: string;
  /** `text` | `file` | `url` | `faq` — escolhe o fatiador (D-12). */
  sourceType: string;
  content: string;
}

export interface IngestResult {
  chunkCount: number;
  /** Identificador PEDIDO ao provedor (D-4); nulo = fatias só léxicas. */
  embeddingModel: string | null;
  /** Falha do provedor de embeddings: as fatias ficaram gravadas, só léxicas. */
  embedError: unknown;
}

export interface RetrieveOptions {
  /** Excerpts to return (default: the backend's `topK`, or
   *  `KNOWLEDGE_TOP_K`). */
  k?: number;
  /** Cosine-distance ceiling for the semantic half (default
   *  `KNOWLEDGE_MAX_DISTANCE`). */
  maxDistance?: number;
}

export interface KnowledgeSearch {
  hits: KnowledgeHit[];
  /** The hybrid RPC failed (database error): `hits` is empty because the
   *  search did not run, not because nothing matched. */
  searchFailed: boolean;
  /** A query embedding went into the search. */
  usedEmbedding: boolean;
  /** The account has an embeddings target but the query embedding failed,
   *  so only the word search ran. */
  embeddingFailed: boolean;
  /** The account has no knowledge-base chunks at all (nothing was searched). */
  knowledgeEmpty: boolean;
}

export type EmbeddingsConfig = Pick<AiConfig, 'embeddingsTarget'>;

/**
 * A base de conhecimento de UM escopo. `ingest` (re)constrói as fatias de um
 * documento; `search` faz a recuperação híbrida. Nenhum dos dois recebe id de
 * conta: o escopo vem fixado na criação da store.
 */
export interface KnowledgeStore<
  SearchOpts extends RetrieveOptions = RetrieveOptions,
> {
  readonly scope: AgentScope;
  ingest(doc: IngestDoc, config: EmbeddingsConfig): Promise<IngestResult>;
  search(
    queryText: string,
    config: EmbeddingsConfig,
    opts?: SearchOpts
  ): Promise<KnowledgeSearch>;
}

/** Filtro encadeável do PostgREST (`.eq`), só o que o backend usa. */
export interface ScopeFilterable {
  eq(column: string, value: string): ScopeFilterable;
}

/**
 * Aplica `.eq(column, value)` a uma consulta do PostgREST preservando o tipo
 * dela (o `eq` do builder devolve `this`). Sem genérico restrito de propósito:
 * o tipo do builder é fundo demais para o TypeScript inferir por restrição.
 */
export function eqScope<Q>(query: Q, column: string, value: string): Q {
  return (query as unknown as ScopeFilterable).eq(
    column,
    value
  ) as unknown as Q;
}

/**
 * O que difere entre os escopos. Interno ao motor: só `account-store.ts` e
 * `platform-store.ts` constroem um.
 */
export interface KnowledgeBackend<SearchOpts extends RetrieveOptions> {
  scope: AgentScope;
  chunksTable: string;
  rpc: string;
  /** Prefixo dos logs (`[ai knowledge]` na conta, igual ao de antes). */
  logTag: string;
  /** Restringe uma consulta às fatias do escopo (conta: `.eq('account_id')`). */
  scopeFilter<Q>(query: Q): Q;
  /** Colunas de escopo gravadas em cada fatia (conta: `{ account_id }`). */
  chunkScopeColumns(): Record<string, unknown>;
  /** Argumentos de escopo da RPC (conta: `{ p_account_id }`), na frente dos demais. */
  rpcScopeArgs(opts: SearchOpts): Record<string, unknown>;
  /** Trechos de uma busca que não pede `k`. Ausente (conta) = `KNOWLEDGE_TOP_K`. */
  topK?: number;
}

// Linhas por INSERT: um vetor de 1536 floats pesa ~15 KB em texto, e um
// documento de 500 mil caracteres passa de 600 fatias — numa requisição só
// o corpo estoura o limite do PostgREST.
const INSERT_BATCH = 40;

interface HybridRow {
  chunk_id: string;
  document_id: string;
  title: string | null;
  heading: string | null;
  content: string;
  distance: number | null;
  lexical_rank: number | null;
  score: number;
  source: string;
}

const ORIGINS: readonly KnowledgeHitOrigin[] = ['semantic', 'lexical', 'both'];

/** Map one hybrid-RPC row (same shape in both scopes); null when malformed. */
export function mapHybridRow(row: unknown): KnowledgeHit | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Partial<HybridRow>;
  if (typeof r.chunk_id !== 'string' || typeof r.content !== 'string') {
    return null;
  }
  const origin = ORIGINS.find((o) => o === r.source);
  if (!origin) return null;
  return {
    chunkId: r.chunk_id,
    documentId: typeof r.document_id === 'string' ? r.document_id : null,
    title: typeof r.title === 'string' ? r.title : null,
    heading: typeof r.heading === 'string' ? r.heading : null,
    content: r.content,
    distance: typeof r.distance === 'number' ? r.distance : null,
    lexicalRank: typeof r.lexical_rank === 'number' ? r.lexical_rank : null,
    score: typeof r.score === 'number' ? r.score : 0,
    origin,
  };
}

/**
 * (Re)build the chunks for one document. Deletes the document's
 * existing chunks, re-chunks the content (section title prefixed,
 * 150-char overlap, Q&A pairs intact — D-12), and — when there is an
 * embeddings target — embeds each chunk, recording the model on the row
 * (D-4). Runs under whatever client the caller passes (service-role for
 * the indexing paths).
 *
 * A DB error throws. An EMBEDDING failure does not: the chunks are still
 * stored (so the document stays searchable lexically) and the error comes
 * back in `embedError`, for the caller's state machine to decide between
 * retry and `error`.
 */
async function ingestWith<O extends RetrieveOptions>(
  db: SupabaseClient,
  backend: KnowledgeBackend<O>,
  config: EmbeddingsConfig,
  doc: IngestDoc
): Promise<IngestResult> {
  const chunks = chunkDocument(doc);

  const replaceChunks = async () => {
    // Replace, don't append — re-ingest must be idempotent.
    const { error: delErr } = await backend.scopeFilter(
      db.from(backend.chunksTable).delete().eq('document_id', doc.id)
    );
    if (delErr) throw delErr;
  };

  if (chunks.length === 0) {
    await replaceChunks();
    return { chunkCount: 0, embeddingModel: null, embedError: null };
  }

  // Embed if a target is set, but DON'T let an embedding failure stop the
  // chunks from being stored: a failed embed must still leave the
  // document searchable lexically.
  let embeddings: number[][] | null = null;
  let embedError: unknown = null;
  const embeddingModel = config.embeddingsTarget
    ? EMBEDDINGS_PROVIDER_CONFIG[config.embeddingsTarget.provider].model
    : null;
  if (config.embeddingsTarget) {
    try {
      embeddings = await embedTexts(
        config.embeddingsTarget,
        chunks.map((c) => c.content)
      );
    } catch (err) {
      embedError = err;
    }
  }

  // Só agora troca as fatias: o embedding de um documento grande leva
  // segundos ou minutos, e apagar ANTES deixaria o documento (num
  // "Reindexar tudo", a base inteira) fora da recuperação durante todo
  // esse tempo.
  await replaceChunks();

  const scopeColumns = backend.chunkScopeColumns();
  const rows = chunks.map((chunk, i) => ({
    document_id: doc.id,
    ...scopeColumns,
    chunk_index: i,
    content: chunk.content,
    heading: chunk.heading,
    embedding: embeddings ? toVectorLiteral(embeddings[i]) : null,
    embedding_model: embeddings ? embeddingModel : null,
  }));

  for (let i = 0; i < rows.length; i += INSERT_BATCH) {
    const { error: insErr } = await db
      .from(backend.chunksTable)
      .insert(rows.slice(i, i + INSERT_BATCH));
    if (insErr) throw insErr;
  }

  return {
    chunkCount: rows.length,
    embeddingModel: embeddings ? embeddingModel : null,
    embedError,
  };
}

/**
 * Search the scope's knowledge base for `queryText` (SPEC 089 D-10).
 *
 * One call to the hybrid RPC: the query embedding (when there is an
 * embeddings target) and the topical words of the text go in together; the
 * RPC fuses both rankings by reciprocal rank and drops a vector-only excerpt
 * beyond the distance ceiling, so a question with no answer in the base
 * brings back nothing instead of the 5 "nearest" chunks.
 *
 * Best-effort (rule 9): every failure degrades to fewer or zero hits and
 * never throws. An embedding failure leaves the lexical half; a hybrid RPC
 * or chunk-count failure returns no hits with `searchFailed` set.
 */
async function searchWith<O extends RetrieveOptions>(
  db: SupabaseClient,
  backend: KnowledgeBackend<O>,
  config: EmbeddingsConfig,
  queryText: string,
  opts: O
): Promise<KnowledgeSearch> {
  const k = opts.k ?? backend.topK ?? KNOWLEDGE_TOP_K;
  const empty: KnowledgeSearch = {
    hits: [],
    searchFailed: false,
    usedEmbedding: false,
    embeddingFailed: false,
    knowledgeEmpty: false,
  };
  const query = queryText.trim();
  if (!query || k <= 0) return empty;

  // Skip everything when the base is empty — otherwise every turn would pay
  // for a query embedding plus an RPC just to get []. One cheap indexed
  // COUNT (head, no rows) instead of a paid embeddings call on the hot path.
  try {
    const { count, error } = await backend.scopeFilter(
      db.from(backend.chunksTable).select('id', { count: 'exact', head: true })
    );
    if (error) {
      // SPEC 092 D-11: falha na contagem não é "nada casou". Só o código vai
      // ao log (a mensagem do banco pode carregar valor de consulta).
      console.error(`${backend.logTag} chunk count failed`, {
        code: (error as { code?: string }).code,
      });
      return { ...empty, searchFailed: true };
    }
    if (!count) return { ...empty, knowledgeEmpty: true };
  } catch (err) {
    console.error(`${backend.logTag} chunk count failed`, {
      code: (err as { code?: string } | null)?.code,
    });
    return { ...empty, searchFailed: true };
  }

  let embeddingLiteral: string | null = null;
  let embeddingModel: string | null = null;
  let embeddingFailed = false;
  if (config.embeddingsTarget) {
    try {
      const [queryEmbedding] = await embedTexts(config.embeddingsTarget, [
        query,
      ]);
      if (queryEmbedding) {
        embeddingLiteral = toVectorLiteral(queryEmbedding);
        embeddingModel =
          EMBEDDINGS_PROVIDER_CONFIG[config.embeddingsTarget.provider].model;
      } else {
        embeddingFailed = true;
      }
    } catch (err) {
      embeddingFailed = true;
      console.error(
        `${backend.logTag} query embedding failed, lexical only:`,
        err
      );
    }
  }

  const lexical = buildLexicalQuery(query);
  // Nothing to search with (no vector, no topical word).
  if (!embeddingLiteral && !lexical) return { ...empty, embeddingFailed };

  try {
    const { data, error } = await db.rpc(backend.rpc, {
      ...backend.rpcScopeArgs(opts),
      p_query: lexical,
      p_query_embedding: embeddingLiteral,
      p_embedding_model: embeddingModel,
      p_match_count: k,
      p_max_distance: opts.maxDistance ?? KNOWLEDGE_MAX_DISTANCE,
    });
    if (!error && Array.isArray(data)) {
      const hits = data
        .map(mapHybridRow)
        .filter((h): h is KnowledgeHit => h !== null)
        .slice(0, k);
      return {
        hits,
        searchFailed: false,
        usedEmbedding: !!embeddingLiteral,
        embeddingFailed,
        knowledgeEmpty: false,
      };
    }
    console.error(`${backend.logTag} hybrid retrieval failed:`, error);
  } catch (err) {
    console.error(`${backend.logTag} hybrid retrieval threw:`, err);
  }

  return {
    hits: [],
    searchFailed: true,
    usedEmbedding: !!embeddingLiteral,
    embeddingFailed,
    knowledgeEmpty: false,
  };
}

/** Monta a store de um escopo sobre o backend dado. Interno ao motor. */
export function createKnowledgeStore<O extends RetrieveOptions>(
  db: SupabaseClient,
  backend: KnowledgeBackend<O>
): KnowledgeStore<O> {
  return {
    scope: backend.scope,
    ingest: (doc, config) => ingestWith(db, backend, config, doc),
    search: (queryText, config, opts) =>
      searchWith(db, backend, config, queryText, (opts ?? {}) as O),
  };
}
