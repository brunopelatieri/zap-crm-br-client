// POST /api/v1/agent/prompt-versions/{id}/restore — make an older version
// the live system prompt. History only grows: the restore is recorded as a
// new version (`source = 'api'`, note `restore:<id>`). Same text as the
// live prompt = nothing written, `changed: false`. Another account's
// version = 404. Scope agent:write, `ai_enabled` strict, config budget, no
// dry run. SPEC 090 F3 (§4.2).
import { restorePromptVersion } from '@/lib/ai/agent-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await agentApiKey(request, 'agent:write', { config: true });
    rejectDryRun(request);
    const { id } = await params;
    const ctx = await apiServiceCtx(key);
    return ok(await restorePromptVersion(ctx, { id }));
  } catch (err) {
    return toApiV1Response(err);
  }
}
