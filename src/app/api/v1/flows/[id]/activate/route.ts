// POST /api/v1/flows/{id}/activate — turn a flow on (scope: flows:write)
// SPEC 090 F6. Runs the full activation check (graph + channel): 422
// `validation_failed` with `details.issues`; a channel outside the
// account is 400 `channel_not_in_account`. `?dry_run=` checks without
// changing anything. An already active flow is checked again and stays
// active (200).
import { isDryRun } from '@/lib/api/v1/dry-run';
import { flowsApiKey, mapFlowOutcome, serializeFlow } from '@/lib/api/v1/flows';
import { setFlowStatus } from '@/lib/flows/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await flowsApiKey(request, 'flows:write', { config: true });
    const { id } = await params;
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await respondV1Write(ctx, async () =>
      mapFlowOutcome(
        await setFlowStatus(ctx, { id, status: 'active' }),
        serializeFlow
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
