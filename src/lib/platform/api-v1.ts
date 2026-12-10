/**
 * Cola das rotas `/api/platform/v1/**` (SPEC 091 F4a, §5.5).
 *
 * Envelope igual ao de `/api/v1` (`{ data }`, `{ data, meta }` e
 * `{ error: { code, message } }`, de `src/lib/api/v1/respond.ts`), para o
 * cliente do MCP ler as duas APIs com o mesmo código. O CONTRATO é outro
 * e mora em `docs/platform-api.md` — nunca em `public/openapi*.json`.
 *
 * Toda rota da v1 de plataforma é:
 *
 *   export const GET = platformRoute('platform:read', async (key, req, params) => {
 *     ...só chama a função de `src/lib/platform/` que o console usa...
 *   });
 *
 * e `platformRoute` garante que NADA roda antes de `requirePlatformApiKey`
 * validar a chave e o escopo: o `service_role` (`key.db`) só existe depois.
 */

import type { NextResponse } from 'next/server';

import {
  fail,
  ok,
  rateLimited,
  toApiErrorResponse,
} from '@/lib/api/v1/respond';
import { isUuid } from '@/lib/api/uuid';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';

import type { AccountDetail } from './accounts';
import {
  requirePlatformApiKey,
  type PlatformApiKeyContext,
  type PlatformScope,
} from './api-keys';
import type { ConsoleResult } from './console-result';
import { isPlatformOwnerEmail } from './owner';

type Params = Record<string, string>;

export function platformRoute<P extends Params = Params>(
  scope: PlatformScope,
  handler: (
    key: PlatformApiKeyContext,
    request: Request,
    params: P
  ) => Promise<NextResponse>
) {
  return async (
    request: Request,
    context: { params: Promise<P> }
  ): Promise<NextResponse> => {
    let key: PlatformApiKeyContext;
    try {
      key = await requirePlatformApiKey(request, scope);
    } catch (err) {
      return toApiErrorResponse(err);
    }
    try {
      return await handler(key, request, await context.params);
    } catch (err) {
      return toApiErrorResponse(err);
    }
  };
}

/**
 * Balde extra das ações do assistente que escrevem ou gastam o provedor
 * (o mesmo `adminAction` do console, por CHAVE em vez de por proprietário).
 * Lança o 429 do envelope; `platformRoute` o converte.
 */
export function enforceAdminBucket(key: PlatformApiKeyContext): void {
  const limit = checkRateLimit(
    `platform-assistant-key:${key.keyId}`,
    RATE_LIMITS.adminAction
  );
  if (!limit.success) throw rateLimited(limit);
}

/** 404 do envelope para um recurso que não existe (ou id fora do formato). */
export function notFound(message = 'Not found'): NextResponse {
  return fail('not_found', message, 404);
}

/** `id` de rota: UUID ou 404, antes de tocar no banco. */
export function uuidOr404(value: string): string | null {
  return isUuid(value) ? value : null;
}

/** Corpo JSON ou `null` (corpo ausente ou que não é JSON). */
export async function readJson(
  request: Request
): Promise<Record<string, unknown> | null> {
  const body = await request.json().catch(() => null);
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
}

/** `ConsoleResult` (o formato dos orquestradores do console) → envelope. */
export function fromConsoleResult<T>(result: ConsoleResult<T>): NextResponse {
  if (result.ok) return ok(result.data);
  return fail(
    result.code,
    result.error,
    result.status,
    undefined,
    result.extra
  );
}

/** Falha `{ status, code, error }` das funções extraídas → envelope. */
export function fromFailure(failure: {
  status: number;
  code: string;
  error: string;
  details?: unknown;
}): NextResponse {
  return fail(
    failure.code,
    failure.error,
    failure.status,
    undefined,
    failure.details !== undefined ? { issues: failure.details } : undefined
  );
}

/** Membro como a API de plataforma o mostra: sem e-mail e sem nome. */
export interface PlatformAccountMember {
  userId: string;
  role: AccountDetail['members'][number]['role'];
  blockedAt: string | null;
  /** O membro é um proprietário da plataforma (A-17 recusa agir aqui). */
  isPlatformOwner: boolean;
}

/**
 * Detalhe da conta sem dado pessoal (SPEC 091 §6, decisão do controle):
 * metadado, plano, estado e membros só por id, papel e bloqueio.
 */
export function toPlatformAccount(detail: AccountDetail) {
  const { members, ...account } = detail;
  return {
    account,
    members: members.map((m): PlatformAccountMember => ({
      userId: m.userId,
      role: m.role,
      blockedAt: m.blockedAt,
      isPlatformOwner: isPlatformOwnerEmail(m.email),
    })),
  };
}
