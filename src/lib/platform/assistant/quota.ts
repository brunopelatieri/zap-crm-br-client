// ============================================================
// Quota, orçamento e limite de taxa do assistente da plataforma
// (SPEC 091 A-4, A-5, A-6, A-18).
//
// `claimAssistantMessage` é a porta única antes de cada mensagem do widget
// (F3). Ordem, e a primeira que recusa decide:
//
//   1. limite de `ASSISTANT_MESSAGES_PER_MINUTE` (10) mensagens/min por
//      usuário — EM MEMÓRIA, por instância (`checkRateLimit`,
//      `ASSISTANT_RATE_LIMIT`). Com mais de uma réplica do app o teto
//      efetivo vira 10 × réplicas: é um freio contra laço e clique
//      repetido, não a proteção de custo;
//   2. `claim_platform_assistant_message` (migração 115, só service role),
//      que decide no banco: assistente configurado e ligado (A-18), conta
//      não bloqueada, usuário owner/admin DESTA conta (A-4), recurso no
//      plano em modo estrito (A-5), `ASSISTANT_MESSAGES_PER_DAY` (40)
//      mensagens/dia por usuário (A-6), teto diário de tokens da CONTA
//      (S-2, 118: 15% do orçamento), orçamento diário de tokens da
//      plataforma (A-6) e quota mensal `assistant_messages_month`, ausente
//      = 0 (A-5), com incremento atômico.
//
//   O teto diário por usuário conta as linhas de `platform_assistant_usage`
//   do dia (gravadas depois de cada turno, `logAssistantUsage`): mensagens
//   em voo ao mesmo tempo passam juntas, e o excesso fica limitado pelo
//   teto por minuto. Turno que falhou no provedor não grava uso e não conta.
//
//   O orçamento diário é conferido ANTES da chamada ao provedor, contra o
//   que já foi gravado em `platform_assistant_usage`: uma mensagem que
//   começa abaixo do teto pode terminar acima dele, e mensagens em voo ao
//   mesmo tempo passam juntas. O excesso fica limitado a um turno por
//   mensagem em voo — aceito pela SPEC (A-6) e documentado aqui.
//
// Fail-closed: erro de banco, RPC ausente (115 não aplicada) ou resposta
// fora do contrato = recusa (`error`), nunca "liberado".
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import type { AiProvider, AiUsage } from '@/lib/ai/types';
import {
  checkRateLimit,
  type RateLimitOptions,
  type RateLimitResult,
} from '@/lib/rate-limit';
import { supabaseAdmin } from '@/lib/supabase/admin';

import { ASSISTANT_MESSAGES_PER_DAY, ASSISTANT_RATE_LIMIT } from './limits';
import {
  ASSISTANT_MESSAGES_METRIC_PREFIX,
  assistantMessagesMetricKey,
} from './plan';
import type { TurnTelemetry } from './telemetry';

export const ASSISTANT_CLAIM_RPC = 'claim_platform_assistant_message';
export const ASSISTANT_USAGE_TABLE = 'platform_assistant_usage';

/** Resultados que o banco devolve (contrato com a 115). */
export const DB_CLAIM_OUTCOMES = [
  'ok',
  'not_configured',
  'account_blocked',
  'forbidden',
  'feature_off',
  'user_daily_limit',
  // SPEC 091 S-2 (118): ESTA conta gastou hoje o seu teto de tokens
  // (`ASSISTANT_ACCOUNT_DAILY_BUDGET_PERCENT` do orçamento global).
  'account_budget_exhausted',
  'budget_exhausted',
  'quota_exceeded',
] as const;

export type DbClaimOutcome = (typeof DB_CLAIM_OUTCOMES)[number];

export type AssistantClaimOutcome = DbClaimOutcome | 'rate_limited' | 'error';

export interface AssistantClaim {
  outcome: AssistantClaimOutcome;
  /** Mensagens já contadas (do mês; em `user_daily_limit`, do dia), quando o banco informou. */
  used: number | null;
  /** Teto correspondente a `used` (mensal do plano, ou o diário por usuário); null = desconhecido. */
  limit: number | null;
  /** `plans.code` da conta (para o filtro de público da base). */
  planCode: string | null;
  /** Só em `rate_limited`: segundos até a janela abrir de novo. */
  retryAfterSeconds?: number;
}

export interface ClaimDeps {
  db?: Pick<SupabaseClient, 'rpc'>;
  rateLimit?: (key: string, opts: RateLimitOptions) => RateLimitResult;
  now?: () => number;
  /** Teto diário por usuário; padrão `ASSISTANT_MESSAGES_PER_DAY`. */
  userDailyLimit?: number;
}

/** Chave do limite em memória (por usuário, não por conta: A-6). */
export function assistantRateLimitKey(userId: string): string {
  return `platform-assistant:${userId}`;
}

function isDbOutcome(v: unknown): v is DbClaimOutcome {
  return (DB_CLAIM_OUTCOMES as readonly unknown[]).includes(v);
}

function asIntOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Normaliza a linha da RPC; qualquer coisa fora do contrato vira `error`. */
export function parseClaimRow(data: unknown): AssistantClaim {
  const row = (Array.isArray(data) ? data[0] : data) as
    Record<string, unknown> | null | undefined;
  if (!row || typeof row !== 'object' || !isDbOutcome(row.outcome)) {
    return { outcome: 'error', used: null, limit: null, planCode: null };
  }
  return {
    outcome: row.outcome,
    used: asIntOrNull(row.used),
    limit: asIntOrNull(row.limit),
    planCode: typeof row.plan_code === 'string' ? row.plan_code : null,
  };
}

/**
 * Reserva UMA mensagem do assistente para `userId` na conta `accountId`.
 * Os dois ids vêm da SESSÃO (rota do widget), nunca do corpo da
 * requisição. `outcome === 'ok'` = pode chamar o provedor (o contador do
 * mês já foi incrementado). Nunca lança.
 */
export async function claimAssistantMessage(
  input: { accountId: string; userId: string },
  deps: ClaimDeps = {}
): Promise<AssistantClaim> {
  const rateLimit = deps.rateLimit ?? checkRateLimit;
  const now = deps.now ?? Date.now;

  const rl = rateLimit(
    assistantRateLimitKey(input.userId),
    ASSISTANT_RATE_LIMIT
  );
  if (!rl.success) {
    return {
      outcome: 'rate_limited',
      used: null,
      limit: null,
      planCode: null,
      retryAfterSeconds: Math.max(1, Math.ceil((rl.reset - now()) / 1000)),
    };
  }

  try {
    const db = deps.db ?? supabaseAdmin();
    const { data, error } = await db.rpc(ASSISTANT_CLAIM_RPC, {
      p_account_id: input.accountId,
      p_user_id: input.userId,
      p_user_daily_limit: deps.userDailyLimit ?? ASSISTANT_MESSAGES_PER_DAY,
    });
    if (error) {
      console.error(
        '[platform assistant] claim failed:',
        (error as { code?: string }).code ?? 'unknown'
      );
      return { outcome: 'error', used: null, limit: null, planCode: null };
    }
    return parseClaimRow(data);
  } catch (err) {
    console.error(
      '[platform assistant] claim threw:',
      err instanceof Error ? err.message : 'unknown'
    );
    return { outcome: 'error', used: null, limit: null, planCode: null };
  }
}

export const ASSISTANT_RELEASE_RPC = 'release_platform_assistant_message';

/**
 * `YYYY-MM` do contador mensal no instante `now` (America/Sao_Paulo, o
 * mesmo relógio da 115). Calcule NO CLAIM e guarde: a devolução de um
 * turno que falha depois da virada do mês tem de voltar ao mês certo.
 */
export function assistantPeriodKey(now: Date): string {
  return assistantMessagesMetricKey(now).slice(
    ASSISTANT_MESSAGES_METRIC_PREFIX.length
  );
}

/**
 * Devolve 1 mensagem da quota mensal (SPEC 091 F3): o provedor falhou ou a
 * gravação do turno falhou depois do claim. Nunca abaixo de zero (117).
 * Melhor esforço: nunca lança; devolve se deu certo.
 */
export async function releaseAssistantMessage(
  input: { accountId: string; periodKey: string },
  deps: { db?: Pick<SupabaseClient, 'rpc'> } = {}
): Promise<boolean> {
  try {
    const db = deps.db ?? supabaseAdmin();
    const { error } = await db.rpc(ASSISTANT_RELEASE_RPC, {
      p_account_id: input.accountId,
      p_period: input.periodKey,
    });
    if (error) {
      console.error(
        '[platform assistant] release failed:',
        (error as { code?: string }).code ?? 'unknown'
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      '[platform assistant] release threw:',
      err instanceof Error ? err.message : 'unknown'
    );
    return false;
  }
}

export interface LogAssistantUsageArgs {
  /** null = uso da plataforma sem conta (teste do provedor, S-2): só o teto global. */
  accountId: string | null;
  userId: string | null;
  threadId: string | null;
  provider: AiProvider;
  model: string;
  /** Uso do provedor (já somado nos passos); null = nada a gravar. */
  usage: AiUsage | null;
  steps?: number;
  /** SPEC 093 E-15: só ids, números e valores de lista fechada. */
  telemetry?: TurnTelemetry;
}

/**
 * Grava uma linha em `platform_assistant_usage` — é dela que sai o
 * orçamento diário (A-6) e a aba Uso do console. Melhor esforço: nunca
 * lança (a resposta já foi gerada), mas o erro vai para o log, porque uma
 * gravação que falha em silêncio deixaria o orçamento diário sem contar.
 * `db` deve ser o cliente de service role (tabela sem policy).
 */
export async function logAssistantUsage(
  db: Pick<SupabaseClient, 'from'>,
  args: LogAssistantUsageArgs
): Promise<void> {
  if (!args.usage) return;
  try {
    const row = {
      account_id: args.accountId,
      user_id: args.userId,
      thread_id: args.threadId,
      provider: args.provider,
      model: args.model,
      prompt_tokens: Math.max(0, Math.floor(args.usage.promptTokens)),
      completion_tokens: Math.max(0, Math.floor(args.usage.completionTokens)),
      total_tokens: Math.max(0, Math.floor(args.usage.totalTokens)),
      ...(args.usage.costUsd !== undefined
        ? { cost_usd: args.usage.costUsd }
        : {}),
      steps: Math.max(0, Math.floor(args.steps ?? 1)),
    };
    const insert = (extra: Partial<TurnTelemetry>) =>
      db.from(ASSISTANT_USAGE_TABLE).insert({ ...row, ...extra });
    let { error } = await insert(args.telemetry ?? {});
    // O consumo vale mais que a telemetria: recusada pelo banco (classes 22 e
    // 23, a linha não entrou), grava só o consumo, como a RPC da 128 faz.
    if (error && args.telemetry && /^2[23]/.test(error.code ?? '')) {
      console.error(
        '[platform assistant] usage telemetry ignored:',
        error.code
      );
      ({ error } = await insert({}));
    }
    if (error) {
      console.error(
        '[platform assistant] usage insert failed:',
        error.code,
        error.message
      );
    }
  } catch (err) {
    console.error(
      '[platform assistant] usage insert threw:',
      err instanceof Error ? err.message : 'unknown'
    );
  }
}
