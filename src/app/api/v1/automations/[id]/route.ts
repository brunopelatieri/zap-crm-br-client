// ============================================================
// GET    /api/v1/automations/{id} — automation + steps (scope: automations:read)
// PATCH  /api/v1/automations/{id} — edit               (scope: automations:write)
// DELETE /api/v1/automations/{id} — delete             (scope: automations:write)
//
// SPEC 090 F5 (§4.6). Another account's automation is 404. PATCH changes
// only the keys sent (`steps` replaces all steps); `is_active` → 400
// (P-16); an ACTIVE automation is validated with the merged result (422
// validation_failed, P-11); `?dry_run=` supported. DELETE has no dry run.
// ============================================================

import {
  automationsApiKey,
  parseAutomationPatch,
  serializeAutomationDetail,
  withAutomationDetail,
} from '@/lib/api/v1/automations';
import { isDryRun } from '@/lib/api/v1/dry-run';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { assertAutomationReferences } from '@/lib/automations/references';
import {
  deleteAutomation,
  getAutomation,
  updateAutomation,
} from '@/lib/automations/service';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { apiServiceCtx, unwrapWritten } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  try {
    const key = await automationsApiKey(request, 'automations:read');
    const { id } = await params;
    const detail = await getAutomation(apiReadServiceCtx(key), { id });
    return ok(serializeAutomationDetail(detail));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const key = await automationsApiKey(request, 'automations:write', {
      config: true,
    });
    const { id } = await params;
    const body = await readJsonBody(request);
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await respondV1Write(ctx, async () => {
      const patch = parseAutomationPatch(body);
      await assertAutomationReferences(ctx, patch);
      return withAutomationDetail(
        ctx,
        await updateAutomation(ctx, {
          id,
          patch: patch as Record<string, unknown>,
        })
      );
    });
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const key = await automationsApiKey(request, 'automations:write', {
      config: true,
    });
    rejectDryRun(request);
    const { id } = await params;
    const ctx = await apiServiceCtx(key);
    unwrapWritten(await deleteAutomation(ctx, { id }));
    return ok({ id, deleted: true });
  } catch (err) {
    return toApiV1Response(err);
  }
}
