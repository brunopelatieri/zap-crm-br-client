// ============================================================
// GET  /api/v1/forms — list forms              (scope: forms:read)
// POST /api/v1/forms — create a form (draft)   (scope: forms:write)
//
// SPEC 090 F4 (§4.5). `forms_enabled` is strict (absent = 403
// feature_not_in_plan). The list is keyset-paginated by `created_at` and
// filters by `?status=`. Create takes `{ template?, locale?, name? }`,
// always starts as `draft`, honours `?dry_run=` and `Idempotency-Key`,
// and pays the `publicApiConfig` budget. Rules: src/lib/forms/service.ts.
// ============================================================

import { isDryRun } from '@/lib/api/v1/dry-run';
import {
  formsApiKey,
  mapWritten,
  readJsonBody,
  serializeFormWithFields,
} from '@/lib/api/v1/forms';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { encodeCursor, parseListParams } from '@/lib/api/v1/pagination';
import { okList } from '@/lib/api/v1/respond';
import { createForm, listForms, parseFormStatus } from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await formsApiKey(request, 'forms:read');
    const { limit, cursor } = parseListParams(request);
    const status = parseFormStatus(
      new URL(request.url).searchParams.get('status')
    );
    const ctx = await apiServiceCtx(key);
    const { items, hasMore } = await listForms(ctx, { limit, cursor, status });
    const last = items[items.length - 1];
    return okList(items, hasMore && last ? encodeCursor(last) : null);
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function POST(request: Request) {
  try {
    const key = await formsApiKey(request, 'forms:write', { config: true });
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await withIdempotency(key, request, body, () =>
      respondV1Write(
        ctx,
        async () =>
          // Empty body = a blank draft with the defaults (the body is optional).
          mapWritten(
            await createForm(ctx, { body: body ?? {} }),
            serializeFormWithFields
          ),
        { status: 201 }
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
