// ============================================================
// Camada de serviço — construtores de `ServiceError` e `throwIfQuota`.
// Status padrão de cada código; mensagens em inglês (vão para a v1).
// ============================================================

import {
  QUOTA_EXCEEDED_STATUS,
  quotaDetails,
  quotaMessage,
} from '@/lib/api/v1/quota';
import { validationMessage, type ValidationIssue } from '@/lib/api/v1/dry-run';
import { parseQuotaError } from '@/lib/plans/errors';

import { ServiceError } from './types';

export function isServiceError(err: unknown): err is ServiceError {
  return err instanceof ServiceError;
}

/** 404 — inexistente OU de outra conta (nunca 403: não vaza existência). */
export function notFound(resource: string): ServiceError {
  return new ServiceError('not_found', `${resource} not found`, 404);
}

/** 400 — entrada mal formada (tipo, campo desconhecido). */
export function badRequestError(message: string): ServiceError {
  return new ServiceError('bad_request', message, 400);
}

/** 422 — entrada bem formada, definição inválida. `details.issues`. */
export function validationError(issues: ValidationIssue[]): ServiceError {
  return new ServiceError(
    'validation_failed',
    validationMessage(issues.length),
    422,
    { issues }
  );
}

/** 409 — o estado atual não permite (ex.: editar disparo enviado). */
export function invalidState(
  message: string,
  details?: Record<string, unknown>
): ServiceError {
  return new ServiceError('invalid_state', message, 409, details);
}

/** 409 — colisão de valor único (nome, slug). */
export function conflict(
  message: string,
  details?: Record<string, unknown>
): ServiceError {
  return new ServiceError('conflict', message, 409, details);
}

/** 409 — o recurso precisa de configuração que só o painel cria. */
export function notConfigured(message: string): ServiceError {
  return new ServiceError('not_configured', message, 409);
}

/**
 * 500 com mensagem genérica no fio. No log vai só o `code` da causa
 * (Postgres/PostgREST) ou o nome do erro: a mensagem do banco pode trazer
 * valores da linha (`Key (phone)=(+55…) already exists`), dado pessoal.
 */
export function internalError(where: string, cause?: unknown): ServiceError {
  console.error(`[service] ${where}:`, describeCause(cause));
  return new ServiceError('internal', 'Internal server error', 500);
}

function describeCause(cause: unknown): string {
  if (cause && typeof cause === 'object') {
    const code = (cause as { code?: unknown }).code;
    if (typeof code === 'string' && code) return `code=${code}`;
    if (cause instanceof Error) return cause.name;
  }
  return cause === undefined ? 'no cause' : 'unknown';
}

/**
 * Lança `ServiceError('quota_exceeded', …, 403, { metric, used, limit })`
 * quando `err` é o `QUOTA_EXCEEDED:<metric>:<used>:<limit>` dos gatilhos;
 * senão não faz nada (o chamador trata o resto). Mesmo parser, mensagem,
 * status e `details` da v1 (`src/lib/api/v1/quota.ts`, P-5).
 */
export function throwIfQuota(err: unknown): void {
  const quota = parseQuotaError(err);
  if (!quota) return;
  throw new ServiceError(
    'quota_exceeded',
    quotaMessage(quota),
    QUOTA_EXCEEDED_STATUS,
    quotaDetails(quota)
  );
}
