// PUT /api/platform/assistant/prompt — salva o prompt vivo (SPEC 091 §5.3).
// Corpo { system_prompt, note? }. Só acrescenta versão se o texto mudou.
import {
  parsePromptInput,
  updatePrompt,
} from '@/lib/platform/assistant/admin/prompt-service';
import {
  readJson,
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function PUT(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const input = parsePromptInput(await readJson(request));
      if (!input.ok) return toResponse(input);
      return respond(await updatePrompt(ctx, input.data));
    },
    { rateLimit: true }
  );
}
