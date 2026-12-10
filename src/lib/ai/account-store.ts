import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createKnowledgeStore,
  eqScope,
  type KnowledgeBackend,
  type KnowledgeStore,
  type RetrieveOptions,
} from './knowledge-store';

// ============================================================
// Base de conhecimento de UMA conta (SPEC 089): `ai_knowledge_*` e
// `match_ai_knowledge_hybrid`. Comportamento idêntico ao de antes da SPEC
// 091: toda leitura e escrita de fatia filtra/grava `account_id`, e a RPC
// recebe `p_account_id` (a própria RPC confere o vínculo quando quem chama
// não é service_role).
// ============================================================

export const ACCOUNT_KNOWLEDGE_CHUNKS_TABLE = 'ai_knowledge_chunks';
export const ACCOUNT_KNOWLEDGE_DOCUMENTS_TABLE = 'ai_knowledge_documents';
export const ACCOUNT_KNOWLEDGE_RPC = 'match_ai_knowledge_hybrid';

function accountBackend(accountId: string): KnowledgeBackend<RetrieveOptions> {
  return {
    scope: { kind: 'account', accountId },
    chunksTable: ACCOUNT_KNOWLEDGE_CHUNKS_TABLE,
    rpc: ACCOUNT_KNOWLEDGE_RPC,
    logTag: '[ai knowledge]',
    scopeFilter: (query) => eqScope(query, 'account_id', accountId),
    chunkScopeColumns: () => ({ account_id: accountId }),
    rpcScopeArgs: () => ({ p_account_id: accountId }),
  };
}

/**
 * A store da conta `accountId`. `accountId` tem de vir da sessão ou da linha
 * já validada (nunca do modelo nem do payload), como antes da refatoração.
 */
export function accountKnowledgeStore(
  db: SupabaseClient,
  accountId: string
): KnowledgeStore {
  return createKnowledgeStore(db, accountBackend(accountId));
}
