// POST /api/v1/knowledge/documents/{id}/reindex — queue one document for
// (re)indexing: back to `pending` with the attempts zeroed, indexed after
// the response. A document being indexed right now → 409 `invalid_state`;
// a stored embeddings key that cannot be read → 409 `not_configured`
// (nothing queued). Without any embeddings key the index is by words only,
// as in the dashboard. Scope agent:write, `ai_enabled` strict, config
// budget, no dry run. SPEC 090 F3 (§4.2).
import { scheduleIndexing } from '@/lib/ai/ingest/route-helpers';
import { reindexKnowledgeDocument } from '@/lib/ai/knowledge-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export const maxDuration = 300;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const key = await agentApiKey(request, 'agent:write', { config: true });
    rejectDryRun(request);
    const { id } = await params;
    const out = await reindexKnowledgeDocument(apiReadServiceCtx(key), { id });
    scheduleIndexing(key.accountId, [out.id]);
    return ok(out);
  } catch (err) {
    return toApiV1Response(err);
  }
}
