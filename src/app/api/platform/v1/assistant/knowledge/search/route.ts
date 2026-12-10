// POST /api/platform/v1/assistant/knowledge/search — platform:assistant:read
// Teste de recuperação: a mesma busca híbrida do assistente, SEM LLM, para o
// público do plano escolhido (`plan_code`; ausente = só documentos `all`).
// A `searchPlatformKnowledge` do console. Gasta um embedding, então passa
// pelo balde extra por chave.

import {
  enforceAdminBucket,
  fromConsoleResult,
  platformRoute,
  readJson,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  parsePlatformKbSearch,
  searchPlatformKnowledge,
} from '@/lib/platform/assistant/admin/knowledge-service';

export const POST = platformRoute(
  'platform:assistant:read',
  async (key, request) => {
    enforceAdminBucket(key);
    const input = parsePlatformKbSearch(await readJson(request));
    if (!input.ok) return fromConsoleResult(input);
    return fromConsoleResult(
      await searchPlatformKnowledge(apiAdminCtx(key), input.data)
    );
  }
);
