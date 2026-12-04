// ============================================================
// POST /api/v1/broadcasts/{id}/send — launch a DRAFT now
// (scope: broadcasts:send).
//
// Body (optional): { "time_zone"?: IANA (default America/Sao_Paulo),
//                    "window_override"?: boolean }
//
// SPEC 090 F7 (§4.4): the dashboard path (`planDashboardBroadcast`
// adopting the draft with `WHERE status = 'draft'` — two calls on the
// same draft never send twice; the second is 409 invalid_state). Send
// window (409 outside_send_window unless `window_override`), opt-out by
// template category, Meta 24 h tier per number (409
// messaging_limit_exceeded, P-25), `broadcast_audit_log`, and the paced
// fan-out (`SEND_BATCH_SIZE` per second) in `after()`. A SCHEDULED
// broadcast is refused (P-12): cancel it, then send. `?dry_run=`
// estimates the audience and checks window, number, template and tier
// without writing. `Idempotency-Key` honoured; pays the `broadcast`
// bucket per key. Response 202 — poll GET /api/v1/broadcasts/{id}.
// ============================================================

import { after } from 'next/server';

import { broadcastsApiKey, parseSendBody } from '@/lib/api/v1/broadcasts';
import { isDryRun } from '@/lib/api/v1/dry-run';
import { mapWritten, readJsonBody } from '@/lib/api/v1/forms';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { sendBroadcastDraft } from '@/lib/broadcasts/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';
import { deliverBroadcast } from '@/lib/whatsapp/broadcast-core';
import {
  SEND_BATCH_DELAY_MS,
  SEND_BATCH_SIZE,
} from '@/lib/whatsapp/broadcast-dispatch';

/** Same ceiling as the dashboard send route: the paced fan-out runs in
 *  `after()` within this route's max duration (see that route). */
export const maxDuration = 300;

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
      respondV1Write(
        ctx,
        async () =>
          mapWritten(
            await sendBroadcastDraft(ctx, { id, ...parseSendBody(body) }),
            ({ plan, summary }) => {
              // Only after the plan is persisted (recipient rows exist):
              // `after()` would run even if the response failed.
              after(() =>
                deliverBroadcast(key.supabase, plan, {
                  batchSize: SEND_BATCH_SIZE,
                  delayMs: SEND_BATCH_DELAY_MS,
                })
              );
              return summary;
            }
          ),
        { status: 202 }
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
