// GET /api/v1/forms/{id}/responses/{rid} — one response (scope: forms:read)
// SPEC 090 F4. Uploaded files come in `files[]` with a signed download URL
// valid for 10 minutes (only files stored in this response's folder).
import { formsApiKey, serializeResponseWithFiles } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { getFormResponse } from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; rid: string }> }
) {
  try {
    const key = await formsApiKey(request, 'forms:read');
    const { id, rid } = await params;
    const ctx = await apiServiceCtx(key);
    const out = await getFormResponse(ctx, { id, responseId: rid });
    const res = ok(serializeResponseWithFiles(out));
    // Signed URLs are 10-minute secrets: no caching.
    res.headers.set('Cache-Control', 'private, no-store');
    return res;
  } catch (err) {
    return toApiV1Response(err);
  }
}
