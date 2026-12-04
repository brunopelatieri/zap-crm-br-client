// ============================================================
// GET    /api/v1/flows/{id} — flow + nodes      (scope: flows:read)
// PUT    /api/v1/flows/{id} — edit header/graph (scope: flows:write)
// DELETE /api/v1/flows/{id} — delete            (scope: flows:write)
//
// SPEC 090 F6. A flow of another account is 404. PUT changes only the keys
// sent and, when `nodes` is sent, replaces the whole graph. On an ACTIVE
// flow the resulting graph is validated like an activation (P-11): 422
// `validation_failed` with `details.issues`, nothing saved. `status` /
// `is_active` in the body is 400 (use …/activate, …/deactivate).
// `?dry_run=` supported on PUT; DELETE has no simulation (400).
// ============================================================

import { isDryRun } from '@/lib/api/v1/dry-run';
import {
  assertFlowReferences,
  assertNoStatusField,
  flowsApiKey,
  mapFlowOutcome,
  serializeFlowWithNodes,
} from '@/lib/api/v1/flows';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { deleteFlow, getFlow, saveFlow } from '@/lib/flows/service';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  try {
    const key = await flowsApiKey(request, 'flows:read');
    const { id } = await params;
    return ok(
      serializeFlowWithNodes(await getFlow(apiReadServiceCtx(key), id))
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function PUT(request: Request, { params }: Ctx) {
  try {
    const key = await flowsApiKey(request, 'flows:write', { config: true });
    const { id } = await params;
    const body = await readJsonBody(request);
    assertNoStatusField(body);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await respondV1Write(ctx, async () => {
      await assertFlowReferences(ctx, body);
      return mapFlowOutcome(
        await saveFlow(ctx, { id, body: body ?? {}, validateWhenActive: true }),
        serializeFlowWithNodes
      );
    });
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const key = await flowsApiKey(request, 'flows:write', { config: true });
    rejectDryRun(request);
    const { id } = await params;
    const out = await deleteFlow(await apiServiceCtx(key), id);
    return ok({ id: out.id, deleted: true });
  } catch (err) {
    return toApiV1Response(err);
  }
}
