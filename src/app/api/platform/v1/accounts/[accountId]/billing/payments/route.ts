// ============================================================
// POST /api/platform/v1/accounts/{accountId}/billing/payments — SPEC 091
// §5.5 (platform:accounts:write)
//
//   Corpo: { paymentRef, paidAt: 'YYYY-MM-DD', periods, method,
//   amountCents?, note? }. `paymentRef` é obrigatório e idempotente: o
//   mesmo identificador de novo devolve `already_applied` sem aplicar
//   outra vez. A guarda A-17 roda antes; o resto é a MESMA
//   `recordManualPayment` do console, com `actor = 'api:<prefixo>'`.
//   Sem estorno pela API (SPEC 091, não-objetivos).
// ============================================================

import { refuseOwnAccount } from '@/lib/platform/api-self-guard';
import {
  fromConsoleResult,
  notFound,
  platformRoute,
  readJson,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { recordManualPayment } from '@/lib/platform/billing-console';

export const POST = platformRoute<{ accountId: string }>(
  'platform:accounts:write',
  async (key, request, params) => {
    const accountId = uuidOr404(params.accountId);
    if (!accountId) return notFound('Account not found');

    const refusal = await refuseOwnAccount(key.db, key, accountId);
    if (refusal) return fromConsoleResult(refusal);

    return fromConsoleResult(
      await recordManualPayment(key.db, {
        accountId,
        ownerEmail: key.createdByEmail,
        actor: key.actor,
        body: await readJson(request),
      })
    );
  }
);
