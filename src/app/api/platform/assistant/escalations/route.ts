// GET /api/platform/assistant/escalations — pedidos de suporte do widget
// (SPEC 091 A-10, S-1), mais novo primeiro. ?state=open|resolved|all
// (padrão open), ?limit (1–100), ?offset. Resumo já mascarado; nunca o
// e-mail nem o nome de quem pediu.
import {
  listEscalations,
  parseEscalationListQuery,
} from '@/lib/platform/assistant/admin/escalations-service';
import {
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function GET(request: Request) {
  return withAssistantAdmin(async (ctx) => {
    const input = parseEscalationListQuery(new URL(request.url).searchParams);
    if (!input.ok) return toResponse(input);
    return respond(await listEscalations(ctx, input.data));
  });
}
