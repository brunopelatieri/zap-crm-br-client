// ============================================================
// Chaves de plano do assistente da plataforma (SPEC 091 A-5). Puro: sem
// banco, sem rede — importável pela tela de plano e pelos testes.
//
// Contrato com a migração 115 (`claim_platform_assistant_message`):
//   recurso   platform_assistant_enabled  (estrito: ausente = desligado)
//   quota     assistant_messages_month    (ausente = 0, falha fechada)
//   contador  assistant_messages:YYYY-MM  (mês em America/Sao_Paulo)
// Mudou lá, muda aqui.
// ============================================================

import {
  FORM_RESPONSES_METRIC_PREFIX,
  monthMetricKey,
} from '@/lib/forms/quota';
import type {
  FeatureKey,
  Plan,
  PlanOverrides,
  UsageQuotaKey,
} from '@/lib/plans/types';

import { ASSISTANT_MESSAGES_MONTH_WHEN_ABSENT } from './limits';

export const ASSISTANT_FEATURE_KEY =
  'platform_assistant_enabled' as const satisfies FeatureKey;

export const ASSISTANT_QUOTA_KEY =
  'assistant_messages_month' as const satisfies UsageQuotaKey;

export const ASSISTANT_MESSAGES_METRIC_PREFIX = 'assistant_messages:';

/** `assistant_messages:YYYY-MM` do instante `now` (mesmo relógio de `form_responses:`). */
export function assistantMessagesMetricKey(now: Date): string {
  return monthMetricKey(now).replace(
    FORM_RESPONSES_METRIC_PREFIX,
    ASSISTANT_MESSAGES_METRIC_PREFIX
  );
}

/**
 * O plano efetivo da conta inclui o assistente? Espelha
 * `plan_feature_strict()` (096): `plans.features || limit_overrides`, a
 * exceção da conta vence, e só `true` literal liga (ausente = desligado).
 */
export function planIncludesAssistant(
  plan: Pick<Plan, 'features'>,
  overrides: PlanOverrides
): boolean {
  const override = overrides[ASSISTANT_FEATURE_KEY];
  const value =
    override !== undefined ? override : plan.features[ASSISTANT_FEATURE_KEY];
  return value === true;
}

/**
 * A-18 no catálogo público: enquanto o assistente da plataforma não existe
 * (sem config, sem chave ou desligado), nenhum plano o anuncia — nem o
 * recurso nem a quota. Devolve uma cópia sem as duas chaves; com o
 * assistente disponível, devolve a linha intacta.
 */
export function hideAssistantFromCatalog<
  T extends { features: unknown; limits: unknown },
>(row: T, assistantAvailable: boolean): T {
  if (assistantAvailable) return row;
  const features = { ...((row.features ?? {}) as Record<string, unknown>) };
  const limits = { ...((row.limits ?? {}) as Record<string, unknown>) };
  delete features[ASSISTANT_FEATURE_KEY];
  delete limits[ASSISTANT_QUOTA_KEY];
  return { ...row, features, limits };
}

/**
 * Teto mensal do assistente a partir de `plans.limits` mesclado com a
 * exceção da conta (`override` vence). Ausente ou não inteiro = 0 (falha
 * fechada, F0 ratificada), igual a `claim_platform_assistant_message`.
 */
export function assistantMonthlyLimit(
  limits: Record<string, unknown>,
  override?: unknown
): number {
  const raw = override !== undefined ? override : limits[ASSISTANT_QUOTA_KEY];
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0
    ? raw
    : ASSISTANT_MESSAGES_MONTH_WHEN_ABSENT;
}

/**
 * Limite exibido no cartão do catálogo: a quota do assistente ausente
 * aparece como 0 (não como "ilimitado"); as demais seguem `null` =
 * ilimitado.
 */
export function catalogQuotaLimit(
  limits: Record<string, unknown>,
  key: string
): number | null {
  if (key === ASSISTANT_QUOTA_KEY) return assistantMonthlyLimit(limits);
  const v = limits[key];
  return typeof v === 'number' ? v : null;
}
