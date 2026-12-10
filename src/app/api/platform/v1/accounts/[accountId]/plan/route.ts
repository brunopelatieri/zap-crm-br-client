// ============================================================
// PUT /api/platform/v1/accounts/{accountId}/plan — SPEC 091 §5.5
// (platform:accounts:write)
//
//   Corpo: { planCode?, status?, limitOverrides?, note?, reason? }. A
//   guarda A-17 roda antes; a troca é a MESMA `changeAccountPlanFromBody`
//   do console (`changeAccountPlan` + `account_plan_events` +
//   `platform_audit_log`), com `actor = 'api:<prefixo da chave>'`.
// ============================================================

import { ok } from '@/lib/api/v1/respond';
import { refuseOwnAccount } from '@/lib/platform/api-self-guard';
import {
  fromConsoleResult,
  fromFailure,
  notFound,
  platformRoute,
  readJson,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { changeAccountPlanFromBody } from '@/lib/platform/plan-console';

export const PUT = platformRoute<{ accountId: string }>(
  'platform:accounts:write',
  async (key, request, params) => {
    const accountId = uuidOr404(params.accountId);
    if (!accountId) return notFound('Account not found');

    const refusal = await refuseOwnAccount(key.db, key, accountId);
    if (refusal) return fromConsoleResult(refusal);

    const result = await changeAccountPlanFromBody(key.db, {
      accountId,
      actor: key.actor,
      body: await readJson(request),
    });
    if (!result.ok) return fromFailure(result);
    return ok({ accountPlan: result.accountPlan });
  }
);
