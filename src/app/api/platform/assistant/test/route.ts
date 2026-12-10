// POST /api/platform/assistant/test — ping do provedor SEM gravar (SPEC 091 §5.3).
// Corpo opcional { provider?, model?, api_key? }; sem `api_key` usa a gravada.
// A chave nunca volta na resposta.
import {
  parseProviderTest,
  testAssistantProvider,
} from '@/lib/platform/assistant/admin/config-service';
import {
  readJson,
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function POST(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const input = parseProviderTest(await readJson(request));
      if (!input.ok) return toResponse(input);
      return respond(await testAssistantProvider(ctx, input.data));
    },
    { rateLimit: true }
  );
}
