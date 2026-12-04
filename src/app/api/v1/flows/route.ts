// ============================================================
// GET  /api/v1/flows — list flows               (scope: flows:read)
// POST /api/v1/flows — create a flow (draft)    (scope: flows:write)
//
// SPEC 090 F6 (§4.6). `flows_enabled` is NON-strict (absent = allowed).
// The list is keyset-paginated by `created_at` and filters by `?status=`.
// Create takes `{ name, description?, trigger_type?, trigger_config?,
// channel_id? }` or `{ template_slug, name? }`, always starts as `draft`
// (a body with `status`/`is_active` is 400), honours `?dry_run=` and
// `Idempotency-Key`, and pays the `publicApiConfig` budget.
// Rules: src/lib/flows/service.ts.
// ============================================================

import { isDryRun } from '@/lib/api/v1/dry-run';
import {
  assertFlowReferences,
  assertNoStatusField,
  flowNextCursor,
  flowsApiKey,
  mapFlowOutcome,
  parseFlowStatus,
  serializeFlow,
} from '@/lib/api/v1/flows';
import { readJsonBody } from '@/lib/api/v1/forms';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { parseListParams } from '@/lib/api/v1/pagination';
import { okList } from '@/lib/api/v1/respond';
import { createFlow, listFlowsPage } from '@/lib/flows/service';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await flowsApiKey(request, 'flows:read');
    const { limit, cursor } = parseListParams(request);
    const status = parseFlowStatus(
      new URL(request.url).searchParams.get('status')
    );
    const { items, hasMore } = await listFlowsPage(apiReadServiceCtx(key), {
      limit,
      cursor,
      status,
    });
    return okList(items.map(serializeFlow), flowNextCursor(items, hasMore));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function POST(request: Request) {
  try {
    const key = await flowsApiKey(request, 'flows:write', { config: true });
    const body = await readJsonBody(request);
    assertNoStatusField(body);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await withIdempotency(key, request, body, () =>
      respondV1Write(
        ctx,
        async () => {
          await assertFlowReferences(ctx, body);
          // Empty body = {}: the service answers 400 "name is required".
          return mapFlowOutcome(
            await createFlow(ctx, body ?? {}),
            serializeFlow
          );
        },
        { status: 201 }
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
