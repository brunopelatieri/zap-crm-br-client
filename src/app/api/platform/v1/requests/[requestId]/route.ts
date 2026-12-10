// ============================================================
// GET   /api/platform/v1/requests/{requestId} — platform:read
// PATCH /api/platform/v1/requests/{requestId} — platform:accounts:write
// (SPEC 091 §5.5; o GET por id é acréscimo da F4a, aprovado pelo controle:
// o MCP lê o nome da conta antes de pedir a confirmação.)
//
//   PATCH corpo: { decision: 'approved'|'rejected', note?: string }.
//   Aprovar troca o plano da conta: a guarda A-17 roda antes. Recusar só
//   marca. O resto é a MESMA `resolvePlanRequest` do console, com
//   `actor = 'api:<prefixo da chave>'`.
// ============================================================

import { fail, ok } from '@/lib/api/v1/respond';
import { refuseOwnAccount } from '@/lib/platform/api-self-guard';
import {
  fromConsoleResult,
  fromFailure,
  notFound,
  platformRoute,
  readJson,
  uuidOr404,
} from '@/lib/platform/api-v1';
import {
  getPlanRequest,
  parseDecision,
  resolvePlanRequest,
} from '@/lib/platform/requests-console';

export const GET = platformRoute<{ requestId: string }>(
  'platform:read',
  async (key, _request, params) => {
    const id = uuidOr404(params.requestId);
    if (!id) return notFound('Plan request not found');

    const result = await getPlanRequest(key.db, id);
    if (!result.ok) return fromFailure(result);
    if (!result.request) return notFound('Plan request not found');
    return ok({ request: result.request });
  }
);

export const PATCH = platformRoute<{ requestId: string }>(
  'platform:accounts:write',
  async (key, request, params) => {
    const id = uuidOr404(params.requestId);
    if (!id) return notFound('Plan request not found');

    const parsed = parseDecision(await readJson(request));
    if (!parsed) {
      return fail(
        'bad_request',
        "'decision' ('approved'|'rejected') is required",
        400
      );
    }

    if (parsed.decision === 'approved') {
      const found = await getPlanRequest(key.db, id);
      if (!found.ok) return fromFailure(found);
      if (!found.request) return notFound('Plan request not found');
      const refusal = await refuseOwnAccount(
        key.db,
        key,
        found.request.account_id
      );
      if (refusal) return fromConsoleResult(refusal);
    }

    const result = await resolvePlanRequest(key.db, {
      id,
      decision: parsed.decision,
      note: parsed.note,
      actor: key.actor,
    });
    if (!result.ok) return fromFailure(result);
    return ok({ request: result.request });
  }
);
