// GET /api/platform/v1/assistant/usage — platform:assistant:read
// Tokens e custo por conta e por dia, total do mês e % do orçamento diário.
// `?days` (1–90, padrão 30). A `getAssistantUsage` do console.
// Lê até 50 000 linhas por chamada: passa pelo balde extra por chave
// (30/min, F4B-8), além dos 60/min gerais.

import {
  enforceAdminBucket,
  fromConsoleResult,
  platformRoute,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  getAssistantUsage,
  parseUsageQuery,
} from '@/lib/platform/assistant/admin/usage-service';

export const GET = platformRoute(
  'platform:assistant:read',
  async (key, request) => {
    enforceAdminBucket(key);
    const input = parseUsageQuery(new URL(request.url).searchParams);
    if (!input.ok) return fromConsoleResult(input);
    return fromConsoleResult(
      await getAssistantUsage(apiAdminCtx(key), input.data)
    );
  }
);
