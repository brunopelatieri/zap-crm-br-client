// ============================================================
// POST /api/v1/forms/{id}/links — form link (scope: forms:write)
//
// SPEC 090 F4 (absorbs SPEC 086 I-17). `{ contact_id, source?, ttl_days? }`
// → a personal link with a signed token (the visitor is identified, no
// phone asked); without `contact_id` → the generic link `/f/<slug>`. Only
// published forms (409 invalid_state). The origin is the deployment's
// public one (`NEXT_PUBLIC_SITE_URL`), never the API caller's. Without
// FORM_LINK_SECRET on the deployment: 503 form_link_secret_missing.
// ============================================================

import {
  formsApiKey,
  publicOrigin,
  readJsonBody,
  rejectDryRun,
} from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { createFormLink } from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await formsApiKey(request, 'forms:write');
    rejectDryRun(request);
    const { id } = await params;
    const body = (await readJsonBody(request)) ?? {};
    const ctx = await apiServiceCtx(key);
    const out = await createFormLink(ctx, {
      id,
      body,
      origin: publicOrigin(request),
      defaultSource: 'api',
      allowGeneric: true,
    });
    const contactId =
      body && typeof body === 'object' && 'contact_id' in body
        ? ((body as { contact_id?: unknown }).contact_id ?? null)
        : null;
    return ok({ ...out, contact_id: contactId });
  } catch (err) {
    return toApiV1Response(err);
  }
}
