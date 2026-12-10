// GET /api/platform/assistant/threads — conversas (SOMENTE leitura), com o
// nome da conta e o estado. ?escalated=true filtra as escaladas;
// ?status=open|escalated|closed; ?limit (1–100) e ?offset. SPEC 091 A-11.
import {
  listAssistantThreads,
  parseThreadListQuery,
} from '@/lib/platform/assistant/admin/threads-service';
import {
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function GET(request: Request) {
  return withAssistantAdmin(async (ctx) => {
    const input = parseThreadListQuery(new URL(request.url).searchParams);
    if (!input.ok) return toResponse(input);
    return respond(await listAssistantThreads(ctx, input.data));
  });
}
