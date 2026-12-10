// ============================================================
// Contrato dos diagnósticos do assistente (SPEC 091 A-8).
//
// Cada diagnóstico é UMA função de leitura que recebe o cliente da SESSÃO
// (RLS do usuário que pergunta) e o `accountId` da sessão. Nunca o service
// role: um diagnóstico só vê o que o próprio usuário já veria no painel. O
// `account_id` é filtrado explicitamente além da RLS (defesa em camadas).
//
// O resultado é só contagens, estados, códigos, datas e nomes que o
// próprio cliente criou (campanha, automação, modelo). Texto livre
// (`status_detail`, motivo de rejeição, mensagem de erro) sai mascarado e
// cortado; telefone, contato, corpo de mensagem e passos nunca saem. Antes
// de ir ao modelo, a camada de ferramentas mascara tudo de novo.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

export interface DiagnosticContext {
  /** Cliente da sessão (RLS). Nunca `supabaseAdmin()`. */
  db: SupabaseClient;
  /** Conta da sessão. */
  accountId: string;
  now: Date;
}

export type DiagnosticResult = Record<string, unknown>;

export type DiagnosticFn = (
  ctx: DiagnosticContext
) => Promise<DiagnosticResult>;

/** Janela dos diagnósticos de falha (dias). */
export const FAILURE_WINDOW_DAYS = 30;
/** Itens listados por diagnóstico. */
export const DIAGNOSTIC_LIST_LIMIT = 10;
/** Corte de texto livre mascarado (decisão 7 do controle: `status_detail`). */
export const FREE_TEXT_MAX = 120;

export function minutesBetween(from: string | null, now: Date): number | null {
  if (!from) return null;
  const t = Date.parse(from);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((now.getTime() - t) / 60_000));
}

export function daysAgoIso(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

/** Nome criado pelo próprio cliente (campanha, automação): uma linha, ≤ 80. */
export function shortName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.replace(/\s+/g, ' ').trim();
  return s ? s.slice(0, 80) : null;
}
