// POST /api/v1/forms/{id}/publish — draft → published (scope: forms:write)
// SPEC 090 F4. Publish a draft (validated like the dashboard: 422 validation_failed with `details.issues`).
// Wrong state → 409 invalid_state (`details.status`). `?dry_run=` checks
// without changing anything.
import { isDryRun } from '@/lib/api/v1/dry-run';
import { formsApiKey, mapWritten, serializeForm } from '@/lib/api/v1/forms';
import { transitionForm } from '@/lib/forms/service';
import { apiServiceCtx } from '@/lib/service/context';
import { respondV1Write, toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await formsApiKey(request, 'forms:write', { config: true });
    const { id } = await params;
    const ctx = await apiServiceCtx(key, { dryRun: isDryRun(request) });
    return await respondV1Write(ctx, async () =>
      mapWritten(
        await transitionForm(ctx, { id, transition: 'publish' }),
        serializeForm
      )
    );
  } catch (err) {
    return toApiV1Response(err);
  }
}
