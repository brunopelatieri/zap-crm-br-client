// ============================================================
// GET  /api/v1/agent/examples — the agent's examples (scope: agent:read)
// POST /api/v1/agent/examples — add one (candidate)  (scope: agent:write)
//
// SPEC 090 F3 (§4.2). `ai_enabled` strict. The list is keyset-paginated
// (newest first) and filters by `?status=` and `?source=`. An example
// created through the API is a CANDIDATE (M-4): it reaches no prompt
// until approved with PATCH /agent/examples/{id}. Text is masked of
// personal data before it is stored. `Idempotency-Key` honoured; no dry
// run. Rules: src/lib/ai/examples-service.ts.
// ============================================================

import {
  createExample,
  listExamplesPage,
  parseExampleCreate,
  parseExampleFilters,
} from '@/lib/ai/examples-service';
import { agentApiKey } from '@/lib/api/v1/agent';
import { readJsonBody, rejectDryRun } from '@/lib/api/v1/forms';
import { withIdempotency } from '@/lib/api/v1/idempotency';
import { encodeCursor, parseListParams } from '@/lib/api/v1/pagination';
import { ok, okList } from '@/lib/api/v1/respond';
import { apiServiceCtx } from '@/lib/service/context';
import { apiReadServiceCtx } from '@/lib/service/read-context';
import { toApiV1Response } from '@/lib/service/respond';

export async function GET(request: Request) {
  try {
    const key = await agentApiKey(request, 'agent:read');
    const { limit, cursor } = parseListParams(request);
    const filters = parseExampleFilters(new URL(request.url));
    const { items, hasMore } = await listExamplesPage(apiReadServiceCtx(key), {
      limit,
      cursor,
      ...filters,
    });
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
    const input = parseExampleCreate(body);
    const ctx = await apiServiceCtx(key);
    return await withIdempotency(key, request, body, async () => {
      try {
        return ok(await createExample(ctx, input), 201);
      } catch (err) {
        return toApiV1Response(err);
      }
    });
  } catch (err) {
    return toApiV1Response(err);
  }
}
