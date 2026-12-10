// GET /api/platform/v1/assistant/escalations — platform:assistant:read
// Pedidos de suporte do widget (SPEC 091 A-10, S-1), mais novo primeiro.
// `?state=open|resolved|all` (padrão open), `?limit` (1–100), `?offset`.
// A `listEscalations` do console: resumo já mascarado, sem e-mail nem nome
// de quem pediu.

import { fromConsoleResult, platformRoute } from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  listEscalations,
  parseEscalationListQuery,
} from '@/lib/platform/assistant/admin/escalations-service';

export const GET = platformRoute(
  'platform:assistant:read',
  async (key, request) => {
    const input = parseEscalationListQuery(new URL(request.url).searchParams);
    if (!input.ok) return fromConsoleResult(input);
    return fromConsoleResult(
      await listEscalations(apiAdminCtx(key), input.data)
    );
  }
);
