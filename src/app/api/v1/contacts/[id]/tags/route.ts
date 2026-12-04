// ============================================================
// POST /api/v1/contacts/{id}/tags — add tags without removing the
// others (scope: contacts:write). SPEC 090 F2, §4.3.
//
// Body: { "tags": ["vip", "lead"] } — tag names, created when missing
// (like PATCH and POST /contacts). Returns the contact.
// ============================================================

import { requireApiKey } from '@/lib/auth/api-context';
import { ok } from '@/lib/api/v1/respond';
import { readJsonObject, rejectDryRun } from '@/lib/api/v1/contact-routes';
import { addContactTags, parseTagNames } from '@/lib/contacts/service';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await requireApiKey(request, 'contacts:write');
    rejectDryRun(request);
    const { id } = await params;
    const body = await readJsonObject(request);
    const tags = parseTagNames(body.tags);
    const ctx = await apiServiceCtx(key);
    return ok(await addContactTags(ctx, id, tags));
  } catch (err) {
    return toApiV1Response(err);
  }
}
