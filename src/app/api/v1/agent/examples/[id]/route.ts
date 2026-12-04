// ============================================================
// PATCH  /api/v1/agent/examples/{id} — edit and/or review (scope: agent:write)
// DELETE /api/v1/agent/examples/{id} — delete             (scope: agent:write)
//
// SPEC 090 F3 (§4.2). `ai_enabled` strict, config budget, no dry run.
// Approving a candidate is `PATCH { "status": "approved" }` (the customer
// message is embedded when the account has an embeddings key; `embedded:
// false` = approved but not searchable yet). Over the approved cap → 409
// `invalid_state`. Another account's example = 404.
// ============================================================

import {
  deleteAgentExample,
  parseExamplePatch,
  updateAgentExample,
} from '@/lib/ai/examples-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { apiServiceCtx } from '@/lib/service/context';
import { toApiV1Response } from '@/lib/service/respond';

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const key = await agentApiKey(request, 'agent:write', { config: true });
    rejectDryRun(request);
    const { id } = await params;
    const patch = parseExamplePatch(await readJsonBody(request));
    const ctx = await apiServiceCtx(key);
    return ok(await updateAgentExample(ctx, { id, patch }));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function DELETE(request: Request, { params }: Ctx) {
  try {
    const key = await agentApiKey(request, 'agent:write', { config: true });
    rejectDryRun(request);
    const { id } = await params;
    const ctx = await apiServiceCtx(key);
    return ok(await deleteAgentExample(ctx, { id }));
  } catch (err) {
    return toApiV1Response(err);
  }
}
