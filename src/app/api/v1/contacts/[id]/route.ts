// ============================================================
// GET    /api/v1/contacts/{id} — read a contact   (scope: contacts:read)
// PATCH  /api/v1/contacts/{id} — update a contact (scope: contacts:write)
// DELETE /api/v1/contacts/{id} — delete a contact (scope: contacts:delete)
//
// All are account-scoped: a contact belonging to another account
// returns 404 (never 403 — don't reveal it exists elsewhere).
// PATCH updates only the fields present in the body: `name`, `email`,
// `company`, `tags` (replaces all tags), `custom_fields` and `consent`
// (SPEC 090 F2). DELETE has the dashboard's cascade and reports what
// went with the contact. Rules live in src/lib/contacts/service.ts.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { readJsonObject, rejectDryRun } from '@/lib/api/v1/contact-routes';
import {
  deleteContact,
  getContact,
  parseContactPatch,
  updateContact,
} from '@/lib/contacts/service';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  try {
    const key = await requireApiKey(request, 'contacts:read');
    const { id } = await params;
    return ok(await getContact(apiReadServiceCtx(key), id));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function PATCH(request: Request, { params }: Params) {
  try {
    const key = await requireApiKey(request, 'contacts:write');
    rejectDryRun(request);
    const { id } = await params;
    const patch = parseContactPatch(await readJsonObject(request));
    const ctx = await apiServiceCtx(key);
    return ok(await updateContact(ctx, id, patch));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  try {
    const key = await requireApiKey(request, 'contacts:delete');
    rejectDryRun(request);
    const { id } = await params;
    const ctx = await apiServiceCtx(key);
    return ok(await deleteContact(ctx, id));
  } catch (err) {
    return toApiV1Response(err);
  }
}
