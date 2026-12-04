// ============================================================
// GET /api/v1/templates — approved WhatsApp templates
// (scope: account:read).
//
// SPEC 090 F2, §4.7: read-only account catalogue, no plan item, not
// paginated. `?channel_id=` keeps only the templates that channel can
// send (its WABA plus legacy rows); a QR Code channel has none.
// Rules live in src/lib/catalogs/service.ts.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { listTemplates } from '@/lib/catalogs/service';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await requireApiKey(request, 'account:read');
    const channelId = new URL(request.url).searchParams.get('channel_id');
    return ok(await listTemplates(apiReadServiceCtx(key), { channelId }));
  } catch (err) {
    return toApiV1Response(err);
  }
}
