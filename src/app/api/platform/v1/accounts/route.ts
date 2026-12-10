// ============================================================
// GET /api/platform/v1/accounts — SPEC 091 §5.5 (platform:read)
//
//   Lista paginada de contas com os mesmos filtros e a MESMA
//   `listAccounts` de `GET /api/platform/accounts`. Só metadado, plano,
//   estado e contagens — nada de conteúdo da conta (SPEC 091 §6).
//   Contrato: docs/platform-api.md.
// ============================================================

import { fail, ok } from '@/lib/api/v1/respond';
import { listAccounts } from '@/lib/platform/accounts';
import { parseAccountListQuery } from '@/lib/platform/account-list-query';
import { platformRoute } from '@/lib/platform/api-v1';

export const GET = platformRoute('platform:read', async (key, request) => {
  const parsed = parseAccountListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) return fail('bad_request', parsed.error, 400);

  try {
    return ok(await listAccounts(key.db, parsed.filters));
  } catch (err) {
    console.error('[GET /api/platform/v1/accounts] listAccounts error:', err);
    return fail('internal', 'Internal server error', 500);
  }
});
