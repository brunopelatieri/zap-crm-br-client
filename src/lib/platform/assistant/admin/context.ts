// ============================================================
// Contexto dos serviços de administração do assistente da plataforma
// (SPEC 091 §5.3, F2). As funções de `admin/` são a regra de negócio do
// console `/admin/assistant`; a F4b (`/api/platform/v1`) chama as MESMAS
// funções, trocando só o `actor` (`api:<prefixo>`). Nenhuma regra mora na rota.
//
// `db` é SEMPRE o cliente de service role: as tabelas `platform_*` não têm
// policy. Quem monta o contexto já passou por `requirePlatformOwner()` (ou
// pela chave de plataforma, F4b) — este módulo não autoriza nada.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { consoleActorTag } from '@/lib/platform/audit';

import {
  readUrlHostAllowlist,
  readUrlHostAllowlistDiscarded,
} from './url-allowlist';

export interface AssistantAdminCtx {
  db: SupabaseClient;
  /** `console:<email>` ou `api:<prefixo da chave>` (coluna `actor` da auditoria). */
  actor: string;
  /** Usuário do proprietário (`created_by` dos documentos); null via chave de API. */
  userId: string | null;
  /** Id da chave de API de plataforma (só via API): vai à auditoria do teste (F4B-4). */
  keyId?: string;
  /**
   * Hosts aceitos na importação por URL (F4B-2, `url-allowlist.ts`). Só a API
   * de plataforma define: lista vazia = importação por URL desligada. Ausente
   * (console) = sem lista.
   */
  urlHostAllowlist?: readonly string[];
  /**
   * Entradas da variável da lista que foram descartadas por inválidas
   * (já sem credencial), só para o aviso no log e a mensagem de erro.
   */
  urlHostAllowlistDiscarded?: readonly string[];
}

/** Contexto do console: o ator é o e-mail do proprietário autenticado. */
export function consoleAdminCtx(
  db: SupabaseClient,
  owner: { email: string; userId: string }
): AssistantAdminCtx {
  return { db, actor: consoleActorTag(owner.email), userId: owner.userId };
}

/**
 * Contexto da API de plataforma (F4b): o ator é `api:<prefixo da chave>` e não
 * há usuário (`created_by` dos documentos fica null). `db` é o service role que
 * `requirePlatformApiKey` entrega DEPOIS de validar chave e escopo. A
 * importação por URL fica presa a PLATFORM_ASSISTANT_URL_ALLOWLIST (F4B-2).
 */
export function apiAdminCtx(key: {
  db: SupabaseClient;
  actor: string;
  keyId?: string;
}): AssistantAdminCtx {
  return {
    db: key.db,
    actor: key.actor,
    userId: null,
    ...(key.keyId ? { keyId: key.keyId } : null),
    urlHostAllowlist: readUrlHostAllowlist(),
    urlHostAllowlistDiscarded: readUrlHostAllowlistDiscarded(),
  };
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Nome de campo que parece credencial (`daily_token_budget` e `max_tokens` não casam). */
export const SECRETISH_FIELD =
  /key|secret|password|passwd|credential|bearer|(^|_)token$/i;

/**
 * Primeira chave com cara de credencial em qualquer nível de um valor JSON
 * (objetos e listas), ou `null`. Para corpo livre que a API aceita e devolve
 * (o `config` de ferramenta, F4B-10).
 */
export function findSecretishKey(value: unknown, depth = 0): string | null {
  if (depth > 20 || !value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findSecretishKey(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [k, v] of Object.entries(value)) {
    if (SECRETISH_FIELD.test(k)) return k;
    const hit = findSecretishKey(v, depth + 1);
    if (hit) return hit;
  }
  return null;
}
