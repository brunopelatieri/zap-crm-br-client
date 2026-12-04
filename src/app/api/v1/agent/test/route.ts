// POST /api/v1/agent/test — one turn of the agent without WhatsApp, like
// the dashboard playground: knowledge base, approved examples and the
// enabled tools, with write tools ALWAYS simulated. Returns the reply, the
// sources used and the tool calls. Spends tokens on the account's own
// provider key: config budget plus the per-account `aiDraftAccount`
// budget. Scope agent:write, `ai_enabled` strict. SPEC 090 F3 (§4.2).
import { parseAgentTestBody, testAgent } from '@/lib/ai/agent-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:write', {
      config: true,
      draftAccount: true,
    });
    // Always a simulation: `dry_run` would only suggest otherwise.
    rejectDryRun(request);
    const messages = parseAgentTestBody(await readJsonBody(request));
    return ok(await testAgent(apiReadServiceCtx(key), { messages }));
  } catch (err) {
    return toApiV1Response(err);
  }
}
