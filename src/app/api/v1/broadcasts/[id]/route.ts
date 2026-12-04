// ============================================================
// GET    /api/v1/broadcasts/{id} — broadcast + counts
//        (scope: broadcasts:read OR broadcasts:send, P-8)
// PATCH  /api/v1/broadcasts/{id} — edit a draft or a scheduled broadcast
//        (scope: broadcasts:write)
// DELETE /api/v1/broadcasts/{id} — delete a DRAFT (scope: broadcasts:write)
//
// GET: poll it after a launch — `status` moves 'sending' → 'sent'; the
// delivered/read counts keep climbing as Meta delivery webhooks arrive.
// It keeps the fields it always had and only gains new ones; it reads
// no plan item (unchanged for current integrations).
//
// PATCH (SPEC 090 F7, P-12): only in `draft` or `scheduled`, and the
// state never changes here. A scheduled broadcast, or a draft with a
// fixed recipient list, keeps its audience (409 staged_audience).
// `?dry_run=` supported; pays `publicApiConfig`.
// DELETE (M-10): only `draft` — a sent broadcast is history. No dry run.
// Another account's broadcast is 404. Rules: src/lib/broadcasts/service.ts.
// ============================================================

import {
  broadcastsApiKey,
  parseDraftPatch,
  serializeBroadcast,
  serializeWrittenBroadcast,
} from '@/lib/api/v1/broadcasts';
import { isDryRun } from '@/lib/api/v1/dry-run';
import { mapWritten, readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { requireApiKeyAny } from '@/lib/auth/api-context';
import {
  deleteBroadcastDraft,
  getBroadcast,
  updateBroadcastDraft,
} from '@/lib/broadcasts/service';
import { apiServiceCtx, unwrapWritten } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  try {
    const key = await requireApiKeyAny(request, [
      'broadcasts:read',
      'broadcasts:send',
    ]);
    const { id } = await params;
    const row = await getBroadcast(apiReadServiceCtx(key), { id });
    return ok(serializeBroadcast(row));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const key = await broadcastsApiKey(request, 'broadcasts:write', {
      config: true,
    });
    const { id } = await params;
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await respondV1Write(ctx, async () =>
      mapWritten(
        await updateBroadcastDraft(ctx, { id, patch: parseDraftPatch(body) }),
        serializeWrittenBroadcast
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const key = await broadcastsApiKey(request, 'broadcasts:write');
    rejectDryRun(request);
    const { id } = await params;
    const ctx = await apiServiceCtx(key);
    return ok(unwrapWritten(await deleteBroadcastDraft(ctx, { id })));
  } catch (err) {
    return toApiV1Response(err);
  }
}
