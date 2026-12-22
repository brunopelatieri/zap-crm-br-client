// ============================================================
// GET  /api/platform/v1/assistant/knowledge/documents — assistant:read
// POST /api/platform/v1/assistant/knowledge/documents — assistant:content
// (SPEC 091 A-7, §5.5)
//
//   GET   lista (sem o corpo; o `{id}` devolve o texto).
//   POST  JSON: `source_type` text | faq | url, com `audience` (`all` ou
//         lista de `plans.code`). Arquivo (PDF, DOCX…) só pelo console.
//         O documento nasce `pending`; a indexação roda em `after()`.
// ============================================================

import { ok } from '@/lib/api/v1/respond';
import {
  enforceAdminBucket,
  fromConsoleResult,
  platformRoute,
  readJson,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  createPlatformDocument,
  listPlatformDocuments,
  parsePlatformKbCreate,
} from '@/lib/platform/assistant/admin/knowledge-service';
import { schedulePlatformIndexing } from '@/lib/platform/assistant/admin/route';

// `after()` indexa fora da requisição, dentro deste teto.
export const maxDuration = 300;

export const GET = platformRoute('platform:assistant:read', async (key) =>
  fromConsoleResult(await listPlatformDocuments(apiAdminCtx(key)))
);

export const POST = platformRoute(
  'platform:assistant:content',
  async (key, request) => {
    enforceAdminBucket(key);
    const input = parsePlatformKbCreate(await readJson(request));
    if (!input.ok) return fromConsoleResult(input);
    const result = await createPlatformDocument(apiAdminCtx(key), input.data);
    if (!result.ok) return fromConsoleResult(result);
    schedulePlatformIndexing([result.data.id]);
    return ok(result.data, 201);
  }
);
