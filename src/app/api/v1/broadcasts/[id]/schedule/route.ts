// ============================================================
// POST /api/v1/broadcasts/{id}/schedule — schedule a DRAFT
// (scope: broadcasts:send — scheduling is sending, later).
//
// Body: { "scheduled_at": ISO 8601 (1 min to 90 days ahead),
//         "time_zone"?: IANA (default America/Sao_Paulo),
//         "window_override"?: boolean }
//
// SPEC 090 F7 (§4.4): the dashboard path (`scheduleDashboardBroadcast`
// adopting the draft with `WHERE status = 'draft'`), so the audience,
// opt-out and the Meta 24 h quota are resolved by the cron at send time.
// Outside the allowed send window → 409 outside_send_window with
// `details.suggested_at` (and a `blocked_window` audit entry), unless
// `window_override: true` (recorded in the audit). `?dry_run=` checks
// state, window, number and template without scheduling.
// `Idempotency-Key` honoured (the path, with the id, is part of the
// request fingerprint). Pays the `broadcast` bucket per key.
// ============================================================

import {
  broadcastsApiKey,
  parseScheduleBody,
  serializeWrittenBroadcast,
} from '@/lib/api/v1/broadcasts';
import { isDryRun } from '@/lib/api/v1/dry-run';
import { mapWritten, readJsonBody } from '@/lib/api/v1/forms';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { scheduleBroadcastDraft } from '@/lib/broadcasts/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await broadcastsApiKey(request, 'broadcasts:send', {
      launch: true,
    });
    const { id } = await params;
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await withIdempotency(key, request, body, () =>
      respondV1Write(ctx, async () =>
        mapWritten(
          await scheduleBroadcastDraft(ctx, {
            id,
            ...parseScheduleBody(body),
          }),
          serializeWrittenBroadcast
        )
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
