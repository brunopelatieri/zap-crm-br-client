// ============================================================
// GET    /api/v1/forms/{id} — form + blocks          (scope: forms:read)
// PUT    /api/v1/forms/{id} — edit name, slug, theme… (scope: forms:write)
// DELETE /api/v1/forms/{id} — delete                  (scope: forms:delete)
//
// SPEC 090 F4. A form of another account is 404. PUT changes only the
// keys sent; a PUBLISHED form is validated like a publish (422), an
// archived one is 409 invalid_state; `?dry_run=` supported. DELETE keeps
// the dashboard rule (P-20): published → 409 invalid_state, with responses
// → 409 form_has_responses (`details.count`).
// ============================================================

import { isDryRun } from '@/lib/api/v1/dry-run';
import {
  formsApiKey,
  mapWritten,
  readJsonBody,
  rejectDryRun,
  serializeForm,
  serializeFormWithFields,
} from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { deleteForm, getForm, updateForm } from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  try {
    const key = await formsApiKey(request, 'forms:read');
    const { id } = await params;
    const ctx = await apiServiceCtx(key);
    return ok(serializeFormWithFields(await getForm(ctx, { id })));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function PUT(request: Request, { params }: Ctx) {
  try {
    const key = await formsApiKey(request, 'forms:write', { config: true });
    const { id } = await params;
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await respondV1Write(ctx, async () =>
      mapWritten(await updateForm(ctx, { id, body }), serializeForm)
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const key = await formsApiKey(request, 'forms:delete', { config: true });
    rejectDryRun(request);
    const { id } = await params;
    const ctx = await apiServiceCtx(key);
    const out = await deleteForm(ctx, { id });
    return ok({ id: out.form.id, deleted: true });
  } catch (err) {
    return toApiV1Response(err);
  }
}
