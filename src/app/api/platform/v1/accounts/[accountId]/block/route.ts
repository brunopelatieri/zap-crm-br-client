// ============================================================
// POST /api/platform/v1/accounts/{accountId}/block — SPEC 091 §5.5
// (platform:accounts:write)
//
//   Corpo: { reason?: string }. A guarda A-17 (o proprietário não age
//   sobre a própria conta) roda antes; o bloqueio é a MESMA
//   `blockAccount` do console, com `actor = 'api:<prefixo da chave>'`
//   (A-14): mesma auditoria, mesmo aviso da SPEC 063.
// ============================================================

import { fail, ok } from '@/lib/api/v1/respond';
import { refuseOwnAccount } from '@/lib/platform/api-self-guard';
import {
  fromConsoleResult,
  notFound,
  platformRoute,
  readJson,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { blockAccount } from '@/lib/platform/block';
import { parseReason } from '@/lib/platform/console-result';

export const POST = platformRoute<{ accountId: string }>(
  'platform:accounts:write',
  async (key, request, params) => {
    const accountId = uuidOr404(params.accountId);
    if (!accountId) return notFound('Account not found');

    const refusal = await refuseOwnAccount(key.db, key, accountId);
    if (refusal) return fromConsoleResult(refusal);

    const body = await readJson(request);
    const reason = parseReason(body?.reason);

    const result = await blockAccount(
      key.db,
      { actor: key.actor },
      accountId,
      reason
    );
    if (!result.ok) {
      return result.error === 'not_found'
        ? notFound('Account not found')
        : fail('internal', 'Internal server error', 500);
    }
    return ok({ blocked: true });
  }
);
