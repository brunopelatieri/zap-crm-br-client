// ============================================================
// GET   /api/v1/agent/tools — the agent's tools  (scope: agent:read)
// PATCH /api/v1/agent/tools — switch / allow-lists (scope: agent:write)
//
// SPEC 090 F3 (§4.2). `ai_enabled` strict. Every tool is born off. PATCH
// merges per tool (only the tools and fields sent change; the dashboard
// route replaces the whole `tools_config`): an unknown tool is 400
// `unknown_tool`, an allow-list id outside the account is 400
// `invalid_reference`. The account's HTTP tools are listed read-only and
// without any secret (header values; the URL shows its origin only) — they are managed in
// the dashboard. No AI configuration → 409 `not_configured`. No dry run.
// ============================================================

import {
  getAgentTools,
  parseAgentToolsPatch,
  updateAgentTools,
} from '@/lib/ai/agent-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:read');
    return ok(await getAgentTools(apiReadServiceCtx(key)));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:write', { config: true });
    rejectDryRun(request);
    const patch = parseAgentToolsPatch(await readJsonBody(request));
    const ctx = await apiServiceCtx(key);
    return ok(await updateAgentTools(ctx, patch));
  } catch (err) {
    return toApiV1Response(err);
  }
}
