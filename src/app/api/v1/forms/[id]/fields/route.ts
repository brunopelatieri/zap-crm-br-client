// ============================================================
// PUT /api/v1/forms/{id}/fields — replace the block list (scope: forms:write)
//
// SPEC 090 F4. `{ fields: [...] }` is the FULL ordered list; a block sent
// with its `id` is kept. Drafts accept incomplete blocks; a published form
// is validated like a publish (422 validation_failed). `?dry_run=`
// supported. Runs `form_fields_replace_for_account` (migration 113).
// ============================================================

import { isDryRun } from '@/lib/api/v1/dry-run';
import {
  formsApiKey,
  mapWritten,
  readJsonBody,
  serializeField,
} from '@/lib/api/v1/forms';
import { replaceFormFields } from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await formsApiKey(request, 'forms:write', { config: true });
    const { id } = await params;
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await respondV1Write(ctx, async () =>
      mapWritten(await replaceFormFields(ctx, { id, body }), (out) => ({
        fields: out.fields.map(serializeField),
        version: out.version,
      }))
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
