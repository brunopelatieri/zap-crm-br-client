// ============================================================
// GET /api/v1/members — members that conversations can be assigned
// to: owner, admin, agent; never the e-mail (scope: account:read).
//
// SPEC 090 F2, §4.7: read-only account catalogue, no plan item, not
// paginated. Rules live in src/lib/catalogs/service.ts.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { listMembers } from '@/lib/catalogs/service';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await requireApiKey(request, 'account:read');
    return ok(await listMembers(apiReadServiceCtx(key)));
  } catch (err) {
    return toApiV1Response(err);
  }
}
