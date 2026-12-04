// ============================================================
// GET   /api/v1/agent — the AI agent settings      (scope: agent:read)
// PATCH /api/v1/agent — edit prompt and parameters (scope: agent:write)
//
// SPEC 090 F3 (§4.2). `ai_enabled` strict. GET never returns a provider
// key (only `has_key` / `has_embeddings_key`). PATCH accepts only
// `system_prompt`, `model`, `auto_reply_enabled`,
// `auto_reply_max_per_conversation` and `handoff_agent_id`: no key, no
// provider switch (M-7, M-8), no master switch `is_active` (M-9). Without
// an AI configuration both answer 409 `not_configured` — the API never
// creates it (P-19). A new `model` is checked with the provider using the
// stored key; a changed prompt records a version with `source = 'api'`.
// No dry run (P-14). Rules: src/lib/ai/agent-service.ts.
// ============================================================

import {
  getAgentSettings,
  parseAgentSettingsPatch,
  updateAgentSettings,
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
    return ok(await getAgentSettings(apiReadServiceCtx(key)));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:write', { config: true });
    rejectDryRun(request);
    const patch = parseAgentSettingsPatch(await readJsonBody(request));
    const ctx = await apiServiceCtx(key);
    return ok(await updateAgentSettings(ctx, patch));
  } catch (err) {
    return toApiV1Response(err);
  }
}
