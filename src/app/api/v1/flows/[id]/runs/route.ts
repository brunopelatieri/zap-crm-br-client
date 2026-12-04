// GET /api/v1/flows/{id}/runs — runs of a flow, newest first (scope: flows:read)
// SPEC 090 F6. Keyset-paginated by `started_at`. Each run carries
// `contact_id` (no embedded name or phone) and no `vars` (the customer's
// free-text answers): read the contact with contacts:read when needed.
import { flowsApiKey, runNextCursor } from '@/lib/api/v1/flows';
import { parseListParams } from '@/lib/api/v1/pagination';
import { okList } from '@/lib/api/v1/respond';
import { listFlowRunsPage } from '@/lib/flows/service';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await flowsApiKey(request, 'flows:read');
    const { id } = await params;
    const { limit, cursor } = parseListParams(request);
    const { items, hasMore } = await listFlowRunsPage(apiReadServiceCtx(key), {
      id,
      limit,
      cursor,
    });
    return okList(items, runNextCursor(items, hasMore));
  } catch (err) {
    return toApiV1Response(err);
  }
}
