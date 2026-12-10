// ============================================================
// PUT /api/platform/v1/accounts/{accountId}/billing/period-end — SPEC 091
// §5.5 (platform:accounts:write)
//
//   Corpo: { date: 'YYYY-MM-DD', billingCycle?: 'monthly'|'yearly',
//   reason?: string }. A guarda A-17 roda antes; o resto é a MESMA
//   `changePlanPeriodEnd` do console (validação, RPC, auditoria,
//   atividade do cliente, webhook), com `actor = 'api:<prefixo>'`.
// ============================================================

import { refuseOwnAccount } from '@/lib/platform/api-self-guard';
import {
  fromConsoleResult,
  notFound,
  platformRoute,
  readJson,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { changePlanPeriodEnd } from '@/lib/platform/billing-console';

export const PUT = platformRoute<{ accountId: string }>(
  'platform:accounts:write',
  async (key, request, params) => {
    const accountId = uuidOr404(params.accountId);
    if (!accountId) return notFound('Account not found');

    const refusal = await refuseOwnAccount(key.db, key, accountId);
    if (refusal) return fromConsoleResult(refusal);

    return fromConsoleResult(
      await changePlanPeriodEnd(key.db, {
        accountId,
        ownerEmail: key.createdByEmail,
        actor: key.actor,
        body: await readJson(request),
      })
    );
  }
);
