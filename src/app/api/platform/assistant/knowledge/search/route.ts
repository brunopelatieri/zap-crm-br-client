// POST /api/platform/assistant/knowledge/search — teste de recuperação
// (SPEC 091 §5.3): a mesma busca híbrida que o assistente faz, SEM LLM, para
// o público do plano escolhido (`plan_code`; ausente = só `all`).
import {
  parsePlatformKbSearch,
  searchPlatformKnowledge,
} from '@/lib/platform/assistant/admin/knowledge-service';
import {
  readJson,
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function POST(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const input = parsePlatformKbSearch(await readJson(request));
      if (!input.ok) return toResponse(input);
      return respond(await searchPlatformKnowledge(ctx, input.data));
    },
    { rateLimit: true }
  );
}
