// POST /api/v1/knowledge/search — "test retrieval": the exact search the
// agent runs for a customer message (hybrid, same top-k and distance
// ceiling), WITHOUT calling the LLM. `max_distance` (0–2) overrides the
// ceiling for this call only. It may spend one embedding on the account's
// own key, so it pays the config budget too (P-15). Scope agent:read,
// `ai_enabled` strict. SPEC 090 F3 (§4.2).
import {
  parseKnowledgeSearch,
  searchKnowledgeBase,
} from '@/lib/ai/knowledge-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export async function POST(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:read', { config: true });
    rejectDryRun(request);
    const input = parseKnowledgeSearch(await readJsonBody(request));
    return ok(await searchKnowledgeBase(apiReadServiceCtx(key), input));
  } catch (err) {
    return toApiV1Response(err);
  }
}
