// ============================================================
// POST /api/v1/forms/{id}/responses/delete — erase responses
// (scope: forms:delete)
//
// SPEC 090 F4. `{ ids: [...] }` (1 to 500) or `{ all: true }`. Deletes the
// responses and their uploaded files and gives the bytes back to the
// upload quota (the monthly response counter does not go back). Runs
// `form_responses_delete_for_account` (migration 113). Irreversible: the
// MCP asks for `confirm` and the form name before calling.
// ============================================================

import { formsApiKey, readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { deleteFormResponses } from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await formsApiKey(request, 'forms:delete', { config: true });
    rejectDryRun(request);
    const { id } = await params;
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key);
    const out = await deleteFormResponses(ctx, {
      id,
      body,
      requireConfirmName: false,
      storageAdmin: key.supabase,
    });
    return ok({ deleted: out.deleted, files_removed: out.filesRemoved });
  } catch (err) {
    return toApiV1Response(err);
  }
}
