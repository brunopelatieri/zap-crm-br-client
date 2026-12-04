// ============================================================
// Public API (v1) — AI agent glue (SPEC 090 F3, §4.2).
//
// The rules live in `src/lib/ai/agent-service.ts`, `knowledge-service.ts`
// and `examples-service.ts`. This module is only the guards every
// `/api/v1/agent/**` and `/api/v1/knowledge/**` route runs, in order:
//
//   1. key + scope (`agent:read` / `agent:write`; 401/403, `publicApi`);
//   2. `ai_enabled`, STRICT (403 `feature_not_in_plan`, M-12) — before
//      any budget, so a refusal costs none (Q-19, `guards.ts`);
//   3. `publicApiConfig` (429) on configuration writes, `agent/test` and
//      `knowledge/search` (they spend the account's provider key, P-15);
//   4. `agent/test` only: the per-account `aiDraftAccount` budget, shared
//      with the dashboard playground (same bucket key).
//
// No `dry_run` anywhere on the agent (P-14): writes refuse `?dry_run=true`
// with 400 (`rejectDryRun`), so a caller never believes it simulated.
// ============================================================

import { requireApiKey, type ApiKeyContext } from '@/lib/auth/api-context';
import type { ApiScope } from '@/lib/api-keys/scopes';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';

import { requirePlanThenBudget } from './guards';
import { rateLimited } from './respond';

export async function agentApiKey(
  request: Request,
  scope: Extract<ApiScope, 'agent:read' | 'agent:write'>,
  opts: { config?: boolean; draftAccount?: boolean } = {}
): Promise<ApiKeyContext> {
  const key = await requireApiKey(request, scope);
  await requirePlanThenBudget(key, {
    feature: 'ai_enabled',
    config: opts.config,
    budget: opts.draftAccount
      ? () => {
          // Same bucket as `/api/ai/playground`: the account's key is one wallet.
          const result = checkRateLimit(
            `ai-playground-acct:${key.accountId}`,
            RATE_LIMITS.aiDraftAccount
          );
          if (!result.success) throw rateLimited(result);
        }
      : undefined,
  });
  return key;
}
