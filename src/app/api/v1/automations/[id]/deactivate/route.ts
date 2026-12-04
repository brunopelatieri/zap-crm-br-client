// POST /api/v1/automations/{id}/deactivate — turn the automation
// inactive. `?dry_run=` supported.
// Already in that state = nothing written, 200 with the automation (safe
// to repeat). Scope automations:write. SPEC 090 F5 (§4.6, P-16).
import {
  automationsApiKey,
  withAutomationDetail,
} from '@/lib/api/v1/automations';
import { isDryRun } from '@/lib/api/v1/dry-run';
import { setAutomationActive } from '@/lib/automations/service';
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
    return await respondV1Write(ctx, async () =>
      withAutomationDetail(
        ctx,
        await setAutomationActive(ctx, { id, active: false })
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
