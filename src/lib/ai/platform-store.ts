import type { SupabaseClient } from '@supabase/supabase-js';
import {
  createKnowledgeStore,
  type KnowledgeBackend,
  type KnowledgeStore,
  type RetrieveOptions,
} from './knowledge-store';

// ============================================================
// Base de conhecimento do PRODUTO (SPEC 091 A-1, A-7, §5.1):
// `platform_kb_*` e `match_platform_kb_hybrid` (migração 115).
//
// Tabelas com RLS ligada e NENHUMA policy, e a RPC só executável por
// service_role: `db` tem de ser `supabaseAdmin()`, atrás de
// `requirePlatformOwner()` (console) ou da rota do widget que já resolveu
// conta e plano pela sessão. Nunca recebe nem grava `account_id`: a base do
// produto não tem dado de cliente.
//
// `planCode` filtra pelo público do documento (`audience`): `all` sempre
// entra; um documento restrito a planos só entra quando o plano da conta
// que pergunta está na lista. Sem plano (o teste do console), só `all`.
// ============================================================

export const PLATFORM_KB_CHUNKS_TABLE = 'platform_kb_chunks';
export const PLATFORM_KB_DOCUMENTS_TABLE = 'platform_kb_documents';
export const PLATFORM_KB_RPC = 'match_platform_kb_hybrid';

export interface PlatformSearchOptions extends RetrieveOptions {
  /** `plans.code` da conta que pergunta; null/ausente = só documentos `all`. */
  planCode?: string | null;
}

const PLATFORM_BACKEND: KnowledgeBackend<PlatformSearchOptions> = {
  scope: { kind: 'platform' },
  chunksTable: PLATFORM_KB_CHUNKS_TABLE,
  rpc: PLATFORM_KB_RPC,
  logTag: '[platform knowledge]',
  // A tabela inteira é o escopo: não há filtro a aplicar.
  scopeFilter: (query) => query,
  chunkScopeColumns: () => ({}),
  rpcScopeArgs: (opts) => ({ p_plan_code: normalizePlanCode(opts.planCode) }),
};

/** Código de plano aceito pela RPC; qualquer outra coisa vira "só `all`". */
export function normalizePlanCode(
  code: string | null | undefined
): string | null {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  return /^[a-z0-9_-]{1,64}$/i.test(trimmed) ? trimmed : null;
}

export function platformKnowledgeStore(
  db: SupabaseClient
): KnowledgeStore<PlatformSearchOptions> {
  return createKnowledgeStore(db, PLATFORM_BACKEND);
}
