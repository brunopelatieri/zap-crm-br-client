// ============================================================
// POST /api/v1/broadcasts/{id}/cancel — UNSCHEDULE (scope: broadcasts:write)
//
// SPEC 090 F7 (M-10, P-10): only a `scheduled` broadcast; it goes back to
// `draft` with `scheduled_at`, `scheduled_timezone` and `window_override`
// cleared. On an A/B test the A variant is unscheduled first, then B.
// Recorded as `broadcast.canceled`. Stopping a send in progress is out of
// scope (Q-8): `sending` → 409 invalid_state.
//
// Race with the cron: both run `UPDATE … WHERE status = 'scheduled'`, so
// only one wins. If the cron claimed it first this answers 409
// invalid_state with `details.status = 'sending'` — the broadcast went out.
// No dry run; no body.
// ============================================================

import {
  broadcastsApiKey,
  serializeWrittenBroadcast,
} from '@/lib/api/v1/broadcasts';
import { rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { unscheduleBroadcast } from '@/lib/broadcasts/service';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await broadcastsApiKey(request, 'broadcasts:write');
    rejectDryRun(request);
    const { id } = await params;
    const ctx = await apiServiceCtx(key);
    return ok(
      serializeWrittenBroadcast(await unscheduleBroadcast(ctx, { id }))
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
