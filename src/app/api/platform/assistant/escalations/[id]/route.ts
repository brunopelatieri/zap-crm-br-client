// PATCH /api/platform/assistant/escalations/[id] — { "resolved": true }
// (SPEC 091 S-1). Resolve a escalada (a retenção de 90 dias passa a correr)
// e fecha o fio, se ainda existir. Idempotente. Auditada com o ator
// `console:<email>`, só com ids.
import {
  parseEscalationPatch,
  resolveEscalation,
} from '@/lib/platform/assistant/admin/escalations-service';
import {
  readJson,
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAssistantAdmin(
    async (ctx) => {
      const { id } = await params;
      const body = parseEscalationPatch(await readJson(request));
      if (!body.ok) return toResponse(body);
      return respond(await resolveEscalation(ctx, { id }));
    },
    { rateLimit: true }
  );
}
