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

/**
 * Trechos da base do produto no prompt de um turno (SPEC 093 F4, R-3; a base
 * das contas segue em `KNOWLEDGE_TOP_K`). Medido em 2026-12-25: com 10 em vez
 * de 5, o documento certo chega ao prompt em 177 de 195 casos, e não 162, por
 * cerca de mil tokens a mais por turno. Com as 3 buscas de 3 trechos que o
 * modelo pode pedir, o turno ainda cabe em `MAX_CITED_SOURCES`.
 */
export const PLATFORM_KNOWLEDGE_TOP_K = 10;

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
  topK: PLATFORM_KNOWLEDGE_TOP_K,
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
