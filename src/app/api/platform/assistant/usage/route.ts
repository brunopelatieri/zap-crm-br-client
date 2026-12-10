// GET /api/platform/assistant/usage — tokens e custo por conta e por dia,
// total do mês e % do orçamento diário (SPEC 091 A-6). ?days (1–90, padrão 30).
import {
  getAssistantUsage,
  parseUsageQuery,
} from '@/lib/platform/assistant/admin/usage-service';
import {
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function GET(request: Request) {
  return withAssistantAdmin(async (ctx) => {
    const input = parseUsageQuery(new URL(request.url).searchParams);
    if (!input.ok) return toResponse(input);
    return respond(await getAssistantUsage(ctx, input.data));
  });
}
