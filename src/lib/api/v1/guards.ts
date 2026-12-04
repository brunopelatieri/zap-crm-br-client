// ============================================================
// Public API (v1) — the guards after `requireApiKey`, in ONE order
// (SPEC 090 Q-19).
//
//   1. the plan item (403 `feature_not_in_plan`, 503 when the plan can't
//      be read) — first, so a key whose plan lacks the feature is refused
//      without spending any budget;
//   2. the `publicApiConfig` budget (429), when `config`;
//   3. `budget`, a route-specific bucket (the broadcast launch bucket, the
//      account's AI draft wallet), last.
//
// Every resource glue (`formsApiKey`, `flowsApiKey`, `agentApiKey`,
// `broadcastsApiKey`, `automationsApiKey`) and every route that guards
// by hand goes through here, so the order can't drift per resource again.
// ============================================================

import type { ApiKeyContext } from '@/lib/auth/api-context';

import { requireConfigWriteBudget } from './config-write-limit';
import { requirePlanFeature, type ApiPlanFeature } from './plan-feature';

export interface WriteGuards {
  /** Plan item to require; omitted for resources without one (automations). */
  feature?: ApiPlanFeature;
  /** Charge the `publicApiConfig` budget. */
  config?: boolean;
  /** A further bucket, charged after the config budget. Throws 429. */
  budget?: () => void;
}

/** Plan first, then the budgets. See the header. */
export async function requirePlanThenBudget(
  key: Pick<ApiKeyContext, 'keyId' | 'accountId' | 'supabase'>,
  guards: WriteGuards
): Promise<void> {
  if (guards.feature) await requirePlanFeature(key, guards.feature);
  if (guards.config) requireConfigWriteBudget(key);
  guards.budget?.();
}
