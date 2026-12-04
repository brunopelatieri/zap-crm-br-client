// POST /api/v1/forms/{id}/duplicate — copy as a new draft (scope: forms:write)
// SPEC 090 F4. Optional `{ name }` (default "<name> (copy)"); new slug, no
// responses; counts in the `forms` quota (403 quota_exceeded). Honours
// `?dry_run=` and `Idempotency-Key`.
import { isDryRun } from '@/lib/api/v1/dry-run';
import {
  formsApiKey,
  mapWritten,
  readJsonBody,
  serializeFormWithFields,
} from '@/lib/api/v1/forms';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { duplicateForm } from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await formsApiKey(request, 'forms:write', { config: true });
    const { id } = await params;
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await withIdempotency(key, request, body, () =>
      respondV1Write(
        ctx,
        async () =>
          mapWritten(
            await duplicateForm(ctx, { id, body }),
            serializeFormWithFields
          ),
        { status: 201 }
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
