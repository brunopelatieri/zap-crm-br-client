// GET /api/platform/v1/assistant/threads — platform:assistant:read
// Conversas, SOMENTE leitura, com o nome da conta e o estado. `?escalated=true`,
// `?status=open|escalated|closed`, `?limit` (1–100), `?offset`. A
// `listAssistantThreads` do console, SEM o nome de quem perguntou.

import { ok } from '@/lib/api/v1/respond';
import { fromConsoleResult, platformRoute } from '@/lib/platform/api-v1';
import { toV1Thread } from '@/lib/platform/assistant/admin/api-v1-service';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  listAssistantThreads,
  parseThreadListQuery,
} from '@/lib/platform/assistant/admin/threads-service';

export const GET = platformRoute(
  'platform:assistant:read',
  async (key, request) => {
    const input = parseThreadListQuery(new URL(request.url).searchParams);
    if (!input.ok) return fromConsoleResult(input);
    const result = await listAssistantThreads(apiAdminCtx(key), input.data);
    if (!result.ok) return fromConsoleResult(result);
    return ok({
      threads: result.data.threads.map(toV1Thread),
      hasMore: result.data.hasMore,
    });
  }
);
