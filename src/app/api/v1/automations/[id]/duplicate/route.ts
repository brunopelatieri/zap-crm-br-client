// POST /api/v1/automations/{id}/duplicate — copy as a new INACTIVE
// automation "<name> (Copy)" with the same trigger and steps (scope:
// automations:write). SPEC 090 F5. The copy is not scoped to a channel
// (all channels), like the dashboard's. Honours `?dry_run=` and
// `Idempotency-Key`. No body.
import {
  automationsApiKey,
  withAutomationDetail,
} from '@/lib/api/v1/automations';
import { isDryRun } from '@/lib/api/v1/dry-run';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { duplicateAutomation } from '@/lib/automations/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await automationsApiKey(request, 'automations:write', {
      config: true,
    });
    const { id } = await params;
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await withIdempotency(key, request, null, () =>
      respondV1Write(
        ctx,
        async () =>
          withAutomationDetail(ctx, await duplicateAutomation(ctx, { id })),
        { status: 201 }
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
