// ============================================================
// Public API (v1) — plan-feature guard (SPEC 090 §5.2, M-12).
//
// Called right after `requireApiKey` (which already rejected a blocked
// account) by the routes SPEC 090 adds from F2 onward:
//
//   const ctx = await requireApiKey(request, 'forms:write');
//   await requirePlanFeature(ctx, 'forms_enabled');
//
// Two reading modes, decided per key (M-12, ratified 2026-11-27):
//
//   STRICT     `forms_enabled`, `ai_enabled` — missing key = NOT in the
//              plan. Delegates to the existing gates (`hasFormsFeature`,
//              `hasAiFeature` → `plan_feature_strict()`, migration 096)
//              so the panel and the public API share one decision.
//   NON-STRICT `flows_enabled`, `broadcasts_enabled` — missing key =
//              allowed, only an explicit `false` blocks. Reads
//              `plan_feature()` (migration 067): plan features merged
//              with the account's overrides, missing → true, account
//              without `account_plans` → true, `quotas_enforced = false`
//              → true. Nothing in the `vn` catalog sets them to `false`
//              today (SPEC 090 §3), so this blocks nobody on day one.
//
// `api_v1_enabled` is deliberately NOT readable here (M-12, Q-7): it is
// `false` on the plan of the only active key, and gating only the new
// routes on it would split the API in two. Turning it into a real gate
// is its own SPEC, for every /api/v1 route at once.
//
// Failure mode: fail-closed in both modes. The strict gates already turn
// an RPC error into "not in plan" (403). For the non-strict read an RPC
// error is NOT reported as `feature_not_in_plan` — that would send the
// integrator to the plan page for a transient DB failure — but as a 503
// `internal`, so the write never runs on an unverified plan.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import type { ApiKeyContext } from '@/lib/auth/api-context';
import { hasAiFeature } from '@/lib/ai/plan-gate';
import { hasFormsFeature } from '@/lib/forms/plan-gate';
import type { FeatureKey } from '@/lib/plans/types';

import { ApiError } from './respond';

/** Feature keys the public API guards. `api_v1_enabled` is excluded on
 *  purpose (M-12, Q-7) — the type makes passing it a compile error. */
export type ApiPlanFeature = Extract<
  FeatureKey,
  'forms_enabled' | 'ai_enabled' | 'flows_enabled' | 'broadcasts_enabled'
>;

export const STRICT_PLAN_FEATURES = [
  'forms_enabled',
  'ai_enabled',
] as const satisfies readonly ApiPlanFeature[];

export const NON_STRICT_PLAN_FEATURES = [
  'flows_enabled',
  'broadcasts_enabled',
] as const satisfies readonly ApiPlanFeature[];

/** Public, human-facing name of each feature for the error message. */
const FEATURE_LABEL: Record<ApiPlanFeature, string> = {
  forms_enabled: 'Forms',
  ai_enabled: 'AI agent',
  flows_enabled: 'Flows',
  broadcasts_enabled: 'Broadcasts',
};

type Db = Pick<SupabaseClient, 'rpc'>;

/** 403 `feature_not_in_plan` — stable code, English message. */
export function featureNotInPlan(key: ApiPlanFeature): ApiError {
  return new ApiError(
    'feature_not_in_plan',
    `${FEATURE_LABEL[key]} is not included in this account's plan`,
    403
  );
}

async function readNonStrict(
  db: Db,
  accountId: string,
  key: ApiPlanFeature
): Promise<boolean> {
  const { data, error } = await db.rpc('plan_feature', {
    p_account_id: accountId,
    p_key: key,
  });
  if (error || typeof data !== 'boolean') {
    // No account id in the log (same rule as the strict gates).
    console.error(
      '[api/v1] plan_feature failed:',
      (error as { code?: string } | null)?.code ?? 'unexpected_value'
    );
    throw new ApiError(
      'internal',
      'Could not verify the account plan. Try again later.',
      503
    );
  }
  return data;
}

/**
 * Throws `ApiError` 403 `feature_not_in_plan` when the key's account
 * plan does not include `key`; 503 `internal` when the non-strict read
 * fails. Resolves to `void` when the feature is available.
 *
 * Uses `ctx.supabase` (the service-role client `requireApiKey` hands
 * out): both `plan_feature` and `plan_feature_strict` are executable
 * only by `service_role`.
 */
export async function requirePlanFeature(
  ctx: Pick<ApiKeyContext, 'accountId' | 'supabase'>,
  key: ApiPlanFeature
): Promise<void> {
  let allowed: boolean;
  switch (key) {
    case 'forms_enabled':
      allowed = await hasFormsFeature(ctx.accountId, ctx.supabase);
      break;
    case 'ai_enabled':
      allowed = await hasAiFeature(ctx.accountId, ctx.supabase);
      break;
    case 'flows_enabled':
    case 'broadcasts_enabled':
      allowed = await readNonStrict(ctx.supabase, ctx.accountId, key);
      break;
    default: {
      // Runtime guard for a caller that bypassed the type (e.g. a
      // string from config): never silently allow an unknown key.
      const unknown: never = key;
      throw new Error(`requirePlanFeature: unsupported key ${String(unknown)}`);
    }
  }
  if (!allowed) throw featureNotInPlan(key);
}
