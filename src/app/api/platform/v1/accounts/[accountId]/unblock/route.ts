// ============================================================
// POST /api/platform/v1/accounts/{accountId}/unblock — SPEC 091 §5.5
// (platform:accounts:write)
//
//   A MESMA `unblockAccount` do console, com `actor = 'api:<prefixo>'`.
//   Sem a guarda A-17, como no console: ela existe para impedir que o
//   proprietário se tranque para fora, e desbloquear é o inverso.
// ============================================================

import { fail, ok } from '@/lib/api/v1/respond';
import { notFound, platformRoute, uuidOr404 } from '@/lib/platform/api-v1';
import { unblockAccount } from '@/lib/platform/block';

export const POST = platformRoute<{ accountId: string }>(
  'platform:accounts:write',
  async (key, _request, params) => {
    const accountId = uuidOr404(params.accountId);
    if (!accountId) return notFound('Account not found');

    const result = await unblockAccount(
      key.db,
      { actor: key.actor },
      accountId
    );
    if (!result.ok) {
      return result.error === 'not_found'
        ? notFound('Account not found')
        : fail('internal', 'Internal server error', 500);
    }
    return ok({ blocked: false });
  }
);
