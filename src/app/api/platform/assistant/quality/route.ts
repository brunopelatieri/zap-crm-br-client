// GET /api/platform/assistant/quality — agregados de uso, voto, encaminhamento,
// recuperação e latência, SEM texto. `?from&to` (YYYY-MM-DD, padrão 30 dias),
// `?model`, `?prompt_version` (id). SPEC 093 §5.8. Lê até 50 000 linhas por
// chamada: passa pelo limite de taxa do proprietário.
import {
  getAssistantQuality,
  parseQualityQuery,
} from '@/lib/platform/assistant/admin/quality-service';
import {
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function GET(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const input = parseQualityQuery(new URL(request.url).searchParams);
      if (!input.ok) return toResponse(input);
      return respond(await getAssistantQuality(ctx, input.data));
    },
    { rateLimit: true }
  );
}
