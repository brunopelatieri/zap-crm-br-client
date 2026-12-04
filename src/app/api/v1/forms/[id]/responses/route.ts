// ============================================================
// GET /api/v1/forms/{id}/responses — list responses (scope: forms:read)
//
// SPEC 090 F4. Newest first, keyset-paginated by `started_at`. Filters:
// `?status=` (comma list of partial, completed, abandoned), `?band=`,
// `?since=` (ISO 8601, started at or after) and `?contact_id=`. Never
// returns IP hash, user agent nor resume token.
// ============================================================

import { formsApiKey, serializeResponse } from '@/lib/api/v1/forms';
import { encodeCursor, parseListParams } from '@/lib/api/v1/pagination';
import { okList } from '@/lib/api/v1/respond';
import {
  listFormResponses,
  parseApiResponsesFilter,
} from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await formsApiKey(request, 'forms:read');
    const { id } = await params;
    const { limit, cursor } = parseListParams(request);
    const filter = parseApiResponsesFilter(new URL(request.url).searchParams);
    const ctx = await apiServiceCtx(key);
    const { items, hasMore } = await listFormResponses(ctx, {
      id,
      limit,
      cursor,
      filter,
    });
    const last = items[items.length - 1];
    return okList(
      items.map(serializeResponse),
      hasMore && last
        ? encodeCursor({ created_at: last.started_at, id: last.id })
        : null
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
