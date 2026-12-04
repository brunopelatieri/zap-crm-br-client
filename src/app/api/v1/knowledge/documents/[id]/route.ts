// ============================================================
// GET    /api/v1/knowledge/documents/{id} — full document (scope: agent:read)
// PATCH  /api/v1/knowledge/documents/{id} — edit           (scope: agent:write)
// DELETE /api/v1/knowledge/documents/{id} — delete         (scope: agent:write)
//
// SPEC 090 F3 (§4.2). `ai_enabled` strict. Another account's document =
// 404. PATCH takes `title`, `content` (not on faq), `pairs` (faq only),
// `tags`, `is_enabled`: tags and the switch apply at once; a different
// title or text sends the document back to `pending` and re-indexes it
// after the response (`reindexed` in the answer). DELETE removes the
// excerpts too and frees the plan counter. No dry run.
// ============================================================

import { scheduleIndexing } from '@/lib/ai/ingest/route-helpers';
import {
  deleteKnowledgeDocument,
  getKnowledgeDocument,
  parseKnowledgePatch,
  updateKnowledgeDocument,
} from '@/lib/ai/knowledge-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { ok } from '@/lib/api/v1/respond';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Ctx) {
  try {
    const key = await agentApiKey(request, 'agent:read');
    const { id } = await params;
    return ok(await getKnowledgeDocument(apiReadServiceCtx(key), { id }));
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function PATCH(request: Request, { params }: Ctx) {
  try {
    const key = await agentApiKey(request, 'agent:write', { config: true });
    rejectDryRun(request);
    const { id } = await params;
    const patch = parseKnowledgePatch(await readJsonBody(request));
    const ctx = await apiServiceCtx(key);
    const { document, reindex } = await updateKnowledgeDocument(ctx, {
      id,
      patch,
    });
    if (reindex) scheduleIndexing(ctx.accountId, [id]);
    return ok({ ...document, reindexed: reindex });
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
    return ok(await deleteKnowledgeDocument(ctx, { id }));
  } catch (err) {
    return toApiV1Response(err);
  }
}
