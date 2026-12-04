// GET /api/v1/agent/prompt-versions — the system-prompt history, newest
// first (the last 50). Scope agent:read, `ai_enabled` strict.
// SPEC 090 F3 (§4.2).
import { listPromptVersions } from '@/lib/ai/agent-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { okList } from '@/lib/api/v1/respond';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:read');
    return okList(await listPromptVersions(apiReadServiceCtx(key)), null);
  } catch (err) {
    return toApiV1Response(err);
  }
}
