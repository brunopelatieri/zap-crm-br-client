// ============================================================
// Public API (v1) — configuration-write budget (SPEC 090 §5.2, M-18).
//
// `requireApiKey` already charges every request to `RATE_LIMITS.publicApi`
// (120/min per key). Configuration writes — forms, automations, flows,
// the AI agent and its knowledge base, broadcast drafts, `agent/test` —
// are additionally charged to the tighter `publicApiConfig` bucket, so an
// assistant stuck in a loop can't create a hundred automations in a
// minute. Call it after `requireApiKey` (auth + scope first: a caller
// without the scope learns that, and doesn't burn the budget) and after
// the plan item (Q-19) — that is, through `requirePlanThenBudget`
// (`guards.ts`), which fixes the order for every route:
//
//   const ctx = await requireApiKey(request, 'automations:write');
//   await requirePlanThenBudget(ctx, { config: true });
//
// In memory, per process (`src/lib/rate-limit.ts`): a brake, not a
// guarantee.
// ============================================================

import type { ApiKeyContext } from '@/lib/auth/api-context';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';

import { rateLimited } from './respond';

/** Throws `ApiError` 429 `rate_limited` (with `Retry-After` and
 *  `X-RateLimit-*`) when the key's configuration-write budget is spent. */
export function requireConfigWriteBudget(
  ctx: Pick<ApiKeyContext, 'keyId'>
): void {
  const result = checkRateLimit(
    `apikey-config:${ctx.keyId}`,
    RATE_LIMITS.publicApiConfig
  );
  if (!result.success) throw rateLimited(result);
}
