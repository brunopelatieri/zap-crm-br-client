// ============================================================
// Adaptador das rotas internas `/api/forms/**` para o serviço de
// formulários (SPEC 090 F4, §5.1).
//
// O serviço lança `ServiceError` com os códigos da v1 (`not_found`,
// `invalid_state`, `quota_exceeded`…). O painel lê outro JSON — `{ error:
// 'INVALID_STATE' }`, `{ error: 'QUOTA_EXCEEDED', metric, used, limit }`
// com 409, `{ error: 'INVALID_FORM', issues }` — e a UI traduz por
// `Forms.errors.<código>`. Este adaptador devolve exatamente o JSON e o
// status de antes da extração; erros de sessão/papel/plano seguem
// `toErrorResponse`.
// ============================================================

import type { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { isServiceError } from '@/lib/service/errors';

import { jsonError } from './account-api';
import { FormsValidationError } from './service';

export function toFormsInternalResponse(err: unknown): NextResponse {
  if (err instanceof FormsValidationError) {
    return err.formIssues.length > 0
      ? jsonError('INVALID_FORM', err.internalStatus, {
          issues: err.formIssues,
        })
      : jsonError('INVALID_FORM', err.internalStatus);
  }
  if (!isServiceError(err)) return toErrorResponse(err);

  const details = err.details ?? {};
  switch (err.code) {
    case 'not_found':
      return jsonError(
        err.message === 'Contact not found' ? 'Contact not found' : 'Not found',
        404
      );
    case 'invalid_state':
      return jsonError('INVALID_STATE', 409);
    case 'form_has_responses':
      return jsonError('FORM_HAS_RESPONSES', 409, { count: details.count });
    case 'slug_taken':
      return jsonError('SLUG_TAKEN', 409);
    case 'quota_exceeded':
      return jsonError('QUOTA_EXCEEDED', 409, {
        metric: details.metric,
        used: details.used,
        limit: details.limit,
      });
    case 'form_link_secret_missing':
      return jsonError('FORM_LINK_SECRET_MISSING', 503);
    case 'bad_request':
      return jsonError(err.message, 400, details);
    case 'internal':
      return jsonError('Internal server error', 500);
    default:
      return jsonError(err.message, err.status);
  }
}
