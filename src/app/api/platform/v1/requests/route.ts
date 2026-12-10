// ============================================================
// GET /api/platform/v1/requests — SPEC 091 §5.5 (platform:read)
//
//   Solicitações de plano, pela MESMA `listPlanRequests` de
//   `GET /api/platform/requests`. `?status=pending` (padrão),
//   `approved`, `rejected` ou `all`.
// ============================================================

import { fail, ok } from '@/lib/api/v1/respond';
import { platformRoute } from '@/lib/platform/api-v1';
import { listPlanRequests } from '@/lib/platform/requests-console';

const STATUSES = new Set(['pending', 'approved', 'rejected', 'all']);

export const GET = platformRoute('platform:read', async (key, request) => {
  const status = new URL(request.url).searchParams.get('status') ?? 'pending';
  if (!STATUSES.has(status)) {
    return fail(
      'bad_request',
      "'status' must be one of pending, approved, rejected, all",
      400
    );
  }
  const result = await listPlanRequests(key.db, status);
  if (!result.ok) return fail('internal', result.error, result.status);
  return ok({ requests: result.requests });
});
