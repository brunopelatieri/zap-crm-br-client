import type { SupabaseClient } from '@supabase/supabase-js';
import type { KnowledgeHit } from './types';
import { accountKnowledgeStore } from './account-store';
import type {
  EmbeddingsConfig,
  IngestDoc,
  IngestResult,
  KnowledgeSearch,
  RetrieveOptions,
} from './knowledge-store';

// ============================================================
// Knowledge base of ONE ACCOUNT: ingest (chunk + optionally embed) and
// hybrid retrieve (SPEC 089 F3: one RPC fuses the vector search and the
// Portuguese full-text search by reciprocal rank, behind a distance ceiling).
//
// Since SPEC 091 F1 the engine lives in `knowledge-store.ts` (shared with the
// platform assistant's product base) and this module is the account-scoped
// façade the existing callers use: same signatures, same queries, same
// behaviour. New code may use `accountKnowledgeStore` / `knowledgeStoreFor`.
// ============================================================

export type {
  IngestDoc,
  IngestResult,
  KnowledgeSearch,
  RetrieveOptions,
} from './knowledge-store';
export { mapHybridRow } from './knowledge-store';

/**
 * (Re)build the chunks for one document of the account. See
 * `KnowledgeStore.ingest`: a DB error throws, an embedding failure comes back
 * in `embedError` with the chunks stored lexical-only.
 */
export async function ingestDocument(
  db: SupabaseClient,
  accountId: string,
  config: EmbeddingsConfig,
  doc: IngestDoc
): Promise<IngestResult> {
  return accountKnowledgeStore(db, accountId).ingest(doc, config);
}

/**
 * Search the account's knowledge base for `queryText` (SPEC 089 D-10).
 * Best-effort: never throws (see `KnowledgeStore.search`).
 */
export async function searchKnowledge(
  db: SupabaseClient,
  accountId: string,
  config: EmbeddingsConfig,
  queryText: string,
  opts: RetrieveOptions = {}
): Promise<KnowledgeSearch> {
  return accountKnowledgeStore(db, accountId).search(queryText, config, opts);
}

/**
 * Convenience over `searchKnowledge` for the turn (compose.ts): the hits
 * only. Never throws.
 */
export async function retrieveKnowledge(
  db: SupabaseClient,
  accountId: string,
  config: EmbeddingsConfig,
  queryText: string,
  opts: RetrieveOptions = {}
): Promise<KnowledgeHit[]> {
  return (await searchKnowledge(db, accountId, config, queryText, opts)).hits;
}
