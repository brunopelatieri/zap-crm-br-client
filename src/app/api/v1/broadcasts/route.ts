// ============================================================
// GET  /api/v1/broadcasts — list broadcasts       (scope: broadcasts:read)
// POST /api/v1/broadcasts — launch now (broadcasts:send) or, with
//                           `draft: true`, create a DRAFT (broadcasts:write)
//
// Immediate launch (no `draft`) — unchanged contract:
//   {
//     "name": "July promo",                 // optional label
//     "template_name": "promo_july",        // required, approved template
//     "template_language": "en_US",         // optional (default en_US)
//     "channel_id": "…",                    // optional — official number
//                                            // to send from (SPEC 064 D-3).
//                                            // Absent = default Cloud
//                                            // channel, resolved and
//                                            // RECORDED now.
//     "recipients": [                        // required, 1..1000
//       { "to": "+14155550123", "params": ["Jane"] },
//       { "to": "+14155550124" }
//     ]
//   }
//   The broadcast + its recipient rows are persisted synchronously, then
//   the Meta fan-out runs in `after()` so the request returns fast. Poll
//   `GET /api/v1/broadcasts/{id}` for progress. Response (202):
//   { "data": { "broadcast_id", "channel_id", "status": "sending",
//               "total_recipients", "accepted", "rejected" } }
//   SPEC 090 F7 adds only `Idempotency-Key` (M-11) here; the known gaps of
//   this path (no send window, opt-out or Meta 24 h check) are Q-9 (P-13).
//   `?dry_run=true` is refused (400) on this path: ignoring it would send
//   for real a request that meant to simulate.
//
// Draft (`draft: true`, SPEC 090 F7 §4.4) — never sends. Filter audience
// (`all`, `tags`, `custom_field`) or `recipients: [{ to }]` without
// per-recipient params (P-9). 201 with the broadcast; `?dry_run=` and
// `Idempotency-Key` supported; plan item `broadcasts_enabled` (non-strict),
// then `publicApiConfig`. Rules: src/lib/broadcasts/service.ts.
// ============================================================

import { after, type NextResponse } from 'next/server';

import { hasScope } from '@/lib/api-keys/scopes';
import { requireApiKeyAny, type ApiKeyContext } from '@/lib/auth/api-context';
import {
  parseDraftCreate,
  parseStatusFilter,
  serializeBroadcast,
  serializeWrittenBroadcast,
} from '@/lib/api/v1/broadcasts';
import { isDryRun } from '@/lib/api/v1/dry-run';
import { mapWritten, rejectDryRun } from '@/lib/api/v1/forms';
import { requirePlanThenBudget } from '@/lib/api/v1/guards';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { encodeCursor, parseListParams } from '@/lib/api/v1/pagination';
import {
  badRequest,
  fail,
  forbidden,
  ok,
  okList,
  toApiErrorResponse,
} from '@/lib/api/v1/respond';
import { resolveAuditUserId, ContactError } from '@/lib/api/v1/contacts';
import {
  createBroadcastDraft,
  listBroadcastsPage,
} from '@/lib/broadcasts/service';
import { broadcastsApiKey } from '@/lib/api/v1/broadcasts';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';
import {
  createBroadcast,
  deliverBroadcast,
  BroadcastError,
} from '@/lib/whatsapp/broadcast-core';

// The `after()` fan-out below sends to every recipient sequentially and
// runs within this route's max duration (the same constraint the
// webhook route documents). Give it headroom beyond the platform
// default so a modest batch isn't cut off mid-send — which would leave
// recipient rows 'pending' and the broadcast stuck 'sending'. This is a
// bound, not a guarantee: a near-cap (MAX_RECIPIENTS) audience can
// still exceed 60s, so very large sends should be split across
// requests. A durable queue/cron drain is the complete fix (follow-up).
export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const key = await broadcastsApiKey(request, 'broadcasts:read');
    const { limit, cursor } = parseListParams(request);
    const status = parseStatusFilter(request);
    const { items, hasMore } = await listBroadcastsPage(
      apiReadServiceCtx(key),
      { limit, cursor, status }
    );
    const last = items[items.length - 1];
    return okList(
      items.map(serializeBroadcast),
      hasMore && last ? encodeCursor(last) : null
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}

/** The body as JSON, or `null` when absent or malformed (legacy path). */
async function readBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

export async function POST(request: Request) {
  try {
    const key = await requireApiKeyAny(request, [
      'broadcasts:send',
      'broadcasts:write',
    ]);
    const body = await readBody(request);
    const draft = isRecord(body) ? body.draft : undefined;
    if (draft !== undefined && typeof draft !== 'boolean') {
      throw badRequest("'draft' must be a boolean");
    }

    if (draft === true) {
      if (!hasScope(key.scopes, 'broadcasts:write')) {
        throw forbidden(
          "Creating a draft requires the 'broadcasts:write' scope"
        );
      }
      // Plan before the budget: a refusal costs no budget (Q-19).
      await requirePlanThenBudget(key, {
        feature: 'broadcasts_enabled',
        config: true,
      });
      const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
      return await withIdempotency(key, request, body, () =>
        respondV1Write(
          ctx,
          async () =>
            mapWritten(
              await createBroadcastDraft(ctx, parseDraftCreate(body)),
              serializeWrittenBroadcast
            ),
          { status: 201 }
        )
      );
    }

    if (!hasScope(key.scopes, 'broadcasts:send')) {
      throw forbidden(
        "Launching a broadcast requires the 'broadcasts:send' scope (or send 'draft': true with 'broadcasts:write')"
      );
    }
    rejectDryRun(request);
    return await withIdempotency(key, request, body, () =>
      launchImmediate(key, body)
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}

/** The immediate launch, exactly as before SPEC 090 F7. Never throws. */
async function launchImmediate(
  ctx: ApiKeyContext,
  rawBody: unknown
): Promise<NextResponse> {
  try {
    if (!isRecord(rawBody)) {
      return fail('bad_request', 'Request body must be a JSON object', 400);
    }
    const body = rawBody;

    const templateName =
      typeof body.template_name === 'string' ? body.template_name : '';
    const recipients = Array.isArray(body.recipients) ? body.recipients : [];

    const auditUserId = await resolveAuditUserId(ctx.supabase, ctx.accountId);

    const plan = await createBroadcast(
      ctx.supabase,
      ctx.accountId,
      auditUserId,
      {
        name: typeof body.name === 'string' ? body.name : null,
        templateName,
        templateLanguage:
          typeof body.template_language === 'string'
            ? body.template_language
            : null,
        recipients: recipients.map((r) => ({
          to: typeof r?.to === 'string' ? r.to : '',
          params: Array.isArray(r?.params) ? r.params : undefined,
        })),
        // SPEC 064 D-3/F9 — número oficial escolhido. Ausente = canal
        // Cloud padrão, resolvido e GRAVADO agora por `createBroadcast`.
        channelId:
          typeof body.channel_id === 'string' ? body.channel_id : undefined,
      }
    );

    // Fan out after the response is sent. Uses the same service-role
    // client — no request-scoped auth needed for the Meta calls or
    // the account-scoped row updates.
    after(() => deliverBroadcast(ctx.supabase, plan));

    return ok(
      {
        broadcast_id: plan.broadcastId,
        channel_id: plan.channelId,
        status: 'sending',
        total_recipients: plan.planned.length,
        accepted: plan.planned.length,
        rejected: plan.rejected,
      },
      202
    );
  } catch (err) {
    if (err instanceof BroadcastError) {
      return fail(err.code, err.message, err.status);
    }
    if (err instanceof ContactError) {
      return fail(
        err.code ?? (err.status === 400 ? 'bad_request' : 'internal'),
        err.message,
        err.status
      );
    }
    return toApiErrorResponse(err);
  }
}
