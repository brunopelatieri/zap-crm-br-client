// GET /api/platform/v1/assistant/quality — platform:assistant:read
// Agregados de qualidade do assistente, sem texto de conversa. `?from&to`
// (YYYY-MM-DD, padrão 30 dias), `?model`, `?prompt_version`. A
// `getAssistantQuality` do console. Lê até 50 000 linhas por chamada: passa
// pelo balde extra por chave (30/min), além dos 60/min gerais.

import {
  enforceAdminBucket,
  fromConsoleResult,
  platformRoute,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  getAssistantQuality,
  parseQualityQuery,
} from '@/lib/platform/assistant/admin/quality-service';

export const GET = platformRoute(
  'platform:assistant:read',
  async (key, request) => {
    enforceAdminBucket(key);
    const input = parseQualityQuery(new URL(request.url).searchParams);
    if (!input.ok) return fromConsoleResult(input);
    return fromConsoleResult(
      await getAssistantQuality(apiAdminCtx(key), input.data)
    );
  }
);
