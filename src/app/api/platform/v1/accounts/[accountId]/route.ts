// ============================================================
// GET /api/platform/v1/accounts/{accountId} — SPEC 091 §5.5 (platform:read)
//
//   Metadado, plano, estado e uso × quota da conta, pelas MESMAS
//   `getAccountDetail` e `getAccountPlan` do detalhe do console. Membros
//   só por id, papel e bloqueio: sem e-mail e sem nome (SPEC 091 §6,
//   decisão do controle na F4a). Nada de contato, conversa ou mensagem.
//
//   NÃO existe DELETE nesta rota nem em nenhuma abaixo dela (A-19):
//   `src/app/api/platform/v1/a19.test.ts` falha se alguém criar um.
// ============================================================

import { ok } from '@/lib/api/v1/respond';
import { getAccountDetail } from '@/lib/platform/accounts';
import {
  notFound,
  platformRoute,
  toPlatformAccount,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { getAccountPlan } from '@/lib/plans/account-plan';

export const GET = platformRoute<{ accountId: string }>(
  'platform:read',
  async (key, _request, params) => {
    const accountId = uuidOr404(params.accountId);
    if (!accountId) return notFound('Account not found');

    const [detail, planSnapshot] = await Promise.all([
      getAccountDetail(key.db, accountId),
      getAccountPlan(accountId, key.db).catch((err) => {
        console.error(
          '[GET /api/platform/v1/accounts/[id]] getAccountPlan error:',
          err
        );
        return null;
      }),
    ]);
    if (!detail) return notFound('Account not found');

    return ok({
      ...toPlatformAccount(detail),
      usage: planSnapshot?.usage ?? null,
      quotasEnforced: planSnapshot?.quotasEnforced ?? false,
    });
  }
);
