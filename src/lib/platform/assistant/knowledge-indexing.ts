// ============================================================
// Indexação da base de conhecimento do PRODUTO (SPEC 091 A-7, §5.1).
//
// Mesma máquina de estados da base de conta (SPEC 089 D-9,
// `src/lib/ai/ingest/indexer.ts`) sobre `platform_kb_documents`, com o
// fatiamento e os embeddings da `platformKnowledgeStore`. `db` é SEMPRE o
// cliente de service role (as tabelas não têm policy); quem chama já passou
// por `requirePlatformOwner()` ou é o cron.
//
// F1 entrega as funções; ligar `sweepPlatformKnowledgeIndexing` como fase do
// `/api/automations/cron` e chamar `indexPendingPlatformDocuments` no
// `after()` das rotas do console é da F2 (antes da 115 aplicada, a consulta
// falharia a cada ciclo).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  indexPendingWith,
  sweepWith,
  type IndexBackend,
  type IndexOutcome,
  type SweepResult,
} from '@/lib/ai/ingest/indexer';
import {
  PLATFORM_KB_DOCUMENTS_TABLE,
  platformKnowledgeStore,
} from '@/lib/ai/platform-store';

import { loadPlatformEmbeddingsTarget } from './config';

function platformIndexBackend(db: SupabaseClient): IndexBackend {
  const store = platformKnowledgeStore(db);
  return {
    documentsTable: PLATFORM_KB_DOCUMENTS_TABLE,
    // Sem `account_id`: a base do produto não pertence a conta nenhuma.
    rowColumns:
      'id, title, source_type, content, status, index_attempts, index_started_at',
    logTag: '[platform knowledge]',
    embeddingsKey: () => 'platform',
    loadEmbeddings: () => loadPlatformEmbeddingsTarget(db),
    ingest: (row, embeddings) =>
      store.ingest(
        {
          id: row.id,
          title: row.title,
          sourceType: row.source_type,
          content: row.content,
        },
        { embeddingsTarget: embeddings.target }
      ),
  };
}

/** `after()` das rotas do console: indexa os documentos `pending` pedidos. Nunca lança. */
export function indexPendingPlatformDocuments(
  db: SupabaseClient,
  documentIds: string[]
): Promise<Record<IndexOutcome, number>> {
  return indexPendingWith(db, platformIndexBackend(db), documentIds, null, () =>
    loadPlatformEmbeddingsTarget(db)
  );
}

/** Fase do cron para a base do produto (F2 liga). Nunca lança. */
export function sweepPlatformKnowledgeIndexing(
  db: SupabaseClient,
  now: Date,
  opts: { limit?: number } = {}
): Promise<SweepResult> {
  return sweepWith(db, platformIndexBackend(db), now, opts);
}
