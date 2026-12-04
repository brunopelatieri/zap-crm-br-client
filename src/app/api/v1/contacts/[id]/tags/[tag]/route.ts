// ============================================================
// DELETE /api/v1/contacts/{id}/tags/{tag} — remove one tag from a
// contact (scope: contacts:write). SPEC 090 F2, §4.3.
//
// `{tag}` is the tag id or its name (case-insensitive, URL-encoded).
// Unknown tag → 404; a tag the contact does not have → 200 with
// `removed: false`. Returns { contact, removed }.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { badRequest, ok } from '@/lib/api/v1/respond';
import { rejectDryRun } from '@/lib/api/v1/contact-routes';
import { removeContactTag } from '@/lib/contacts/service';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await requireApiKey(request, 'contacts:write');
    rejectDryRun(request);
    const { id } = await params;
    // The tag name may hold `%`, spaces or accents: decode the raw
    // last path segment exactly once instead of relying on whether the
    // framework already decoded `params.tag`.
    const raw = new URL(request.url).pathname.split('/').pop() ?? '';
    let tag: string;
    try {
      tag = decodeURIComponent(raw);
    } catch {
      throw badRequest('Malformed tag in the URL path');
    }
    const ctx = await apiServiceCtx(key);
    return ok(await removeContactTag(ctx, id, tag));
  } catch (err) {
    return toApiV1Response(err);
  }
}
