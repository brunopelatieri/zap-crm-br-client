// ============================================================
// GET  /api/v1/knowledge/documents — list documents (scope: agent:read)
// POST /api/v1/knowledge/documents — add one         (scope: agent:write)
//
// SPEC 090 F3 (§4.2). `ai_enabled` strict. The list is keyset-paginated
// (newest first) and carries no body (`content`): GET …/{id} returns it.
// POST takes `source_type` text (`title`, `content`), faq (`title`,
// `pairs`) or url (`url`, `title?`); files are uploaded in the dashboard
// only. The page of a URL is fetched on the server with the SSRF guard of
// the dashboard (`unsafe_url` for an internal or private address). The
// document is saved `pending` and indexed after the response. Quota
// `knowledge_documents` → 403 `quota_exceeded`; identical content →
// 409 `duplicate_content`. `Idempotency-Key` honoured; no dry run.
// Rules: src/lib/ai/knowledge-service.ts.
// ============================================================

import { scheduleIndexing } from '@/lib/ai/ingest/route-helpers';
import {
  createKnowledgeDocument,
  listKnowledgeDocumentsPage,
  parseKnowledgeCreate,
} from '@/lib/ai/knowledge-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { encodeCursor, parseListParams } from '@/lib/api/v1/pagination';
import { ok, okList } from '@/lib/api/v1/respond';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

// `after()` indexes outside the request, within this ceiling (SPEC 089 D-9).
export const maxDuration = 300;

export async function GET(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:read');
    const { limit, cursor } = parseListParams(request);
    const { items, hasMore } = await listKnowledgeDocumentsPage(
      apiReadServiceCtx(key),
      { limit, cursor }
    );
    const last = items[items.length - 1];
    return okList(items, hasMore && last ? encodeCursor(last) : null);
  } catch (err) {
    return toApiV1Response(err);
  }
}

export async function POST(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:write', { config: true });
    rejectDryRun(request);
    const body = await readJsonBody(request);
    const input = parseKnowledgeCreate(body);
    const ctx = await apiServiceCtx(key);
    return await withIdempotency(key, request, body, async () => {
      try {
        const doc = await createKnowledgeDocument(ctx, input);
        scheduleIndexing(ctx.accountId, [doc.id]);
        return ok(doc, 201);
      } catch (err) {
        return toApiV1Response(err);
      }
    });
  } catch (err) {
    return toApiV1Response(err);
  }
}
