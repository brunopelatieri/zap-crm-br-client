// ============================================================
// GET  /api/v1/automations — list automations       (scope: automations:read)
// POST /api/v1/automations — create one (inactive)  (scope: automations:write)
//
// SPEC 090 F5 (§4.6). No plan item. The list is keyset-paginated by
// `created_at` and filters by `?is_active=` and `?trigger_type=`. Create
// is always INACTIVE (`is_active` → 400, P-16), checks the account ids it
// references (400 invalid_reference), honours `?dry_run=` and
// `Idempotency-Key`, and pays the `publicApiConfig` budget. Rules:
// src/lib/automations/service.ts.
// ============================================================

import {
  automationsApiKey,
  parseActiveFilter,
  parseAutomationCreate,
  parseTriggerFilter,
  serializeAutomation,
  withAutomationDetail,
} from '@/lib/api/v1/automations';
import { isDryRun } from '@/lib/api/v1/dry-run';
import { readJsonBody } from '@/lib/api/v1/forms';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { encodeCursor, parseListParams } from '@/lib/api/v1/pagination';
import { okList } from '@/lib/api/v1/respond';
import { assertAutomationReferences } from '@/lib/automations/references';
import {
  createAutomation,
  listAutomationsPage,
} from '@/lib/automations/service';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await automationsApiKey(request, 'automations:read');
    const { limit, cursor } = parseListParams(request);
    const isActive = parseActiveFilter(request);
    const triggerType = parseTriggerFilter(request);
    const { items, hasMore } = await listAutomationsPage(
      apiReadServiceCtx(key),
      { limit, cursor, isActive, triggerType }
    );
    const last = items[items.length - 1];
    return okList(
      items.map(serializeAutomation),
      hasMore && last ? encodeCursor(last) : null
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function POST(request: Request) {
  try {
    const key = await automationsApiKey(request, 'automations:write', {
      config: true,
    });
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await withIdempotency(key, request, body, () =>
      respondV1Write(
        ctx,
        async () => {
          const input = parseAutomationCreate(body);
          await assertAutomationReferences(ctx, input);
          return withAutomationDetail(ctx, await createAutomation(ctx, input));
        },
        { status: 201 }
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
