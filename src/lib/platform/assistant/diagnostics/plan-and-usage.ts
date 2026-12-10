import { getAccountPlan } from '@/lib/plans/account-plan';
import { FEATURE_KEYS } from '@/lib/plans/types';

import type { DiagnosticContext, DiagnosticResult } from './types';

/**
 * get_plan_and_usage: plano, estado da assinatura, recursos ligados e uso
 * × teto de cada quota. Nunca preço, referência de pagamento nem nota
 * interna do console.
 */
export async function getPlanAndUsage(
  ctx: DiagnosticContext
): Promise<DiagnosticResult> {
  const snap = await getAccountPlan(ctx.accountId, ctx.db);
  const overrides = snap.accountPlan.limitOverrides as Record<string, unknown>;
  const features: Record<string, boolean> = {};
  for (const key of FEATURE_KEYS) {
    const o = overrides[key];
    const v = o !== undefined ? o : snap.plan.features[key];
    features[key] = v === true;
  }
  return {
    plan: { code: snap.plan.code, name: snap.plan.name },
    subscription: {
      status: snap.accountPlan.status,
      billing_cycle: snap.accountPlan.billingCycle,
      trial_ends_at: snap.accountPlan.trialEndsAt,
      current_period_end: snap.accountPlan.currentPeriodEnd,
      grace_until: snap.accountPlan.graceUntil,
      cancel_at_period_end: snap.accountPlan.cancelAtPeriodEnd,
    },
    quotas_enforced: snap.quotasEnforced,
    features,
    usage: snap.usage.buckets.map((b) => ({
      quota: b.key,
      used: b.used,
      limit: b.limit,
      status: b.status,
    })),
  };
}
