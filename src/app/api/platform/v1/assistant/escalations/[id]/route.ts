// PATCH /api/platform/v1/assistant/escalations/{id} — platform:assistant:content
// Corpo `{ "resolved": true }` (SPEC 091 S-1). A `resolveEscalation` do
// console: grava `resolved_at` (a retenção de 90 dias passa a correr) e
// fecha o fio, se ainda existir. Idempotente (`changed: false`). Auditada
// com `actor = 'api:<prefixo>'` (A-14), só com ids. Reabrir não existe.

import {
  enforceAdminBucket,
  fromConsoleResult,
  notFound,
  platformRoute,
  readJson,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  parseEscalationPatch,
  resolveEscalation,
} from '@/lib/platform/assistant/admin/escalations-service';

type Params = { id: string };

export const PATCH = platformRoute<Params>(
  'platform:assistant:content',
  async (key, request, params) => {
    const id = uuidOr404(params.id);
    if (!id) return notFound('Escalation not found');
    enforceAdminBucket(key);
    const body = parseEscalationPatch(await readJson(request));
    if (!body.ok) return fromConsoleResult(body);
    return fromConsoleResult(await resolveEscalation(apiAdminCtx(key), { id }));
  }
);
