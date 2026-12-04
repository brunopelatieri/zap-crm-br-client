// POST /api/v1/flows/{id}/deactivate — turn a flow off (scope: flows:write)
// SPEC 090 F6. Back to `draft`, unconditionally (runs in progress keep
// going until they end or time out; no new run starts). `?dry_run=`
// supported. Any state ends as `draft` (an archived flow too); archiving
// stays in the dashboard.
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
        await setFlowStatus(ctx, { id, status: 'draft' }),
        serializeFlow
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
