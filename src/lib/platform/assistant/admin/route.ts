// ============================================================
// Pedaços comuns das rotas `/api/platform/assistant/**` (SPEC 091 §5.3).
//
// ORDEM que toda rota segue, e que este módulo impõe:
//   1. `requirePlatformOwner()` — sem `PLATFORM_OWNER_EMAILS`, sem sessão,
//      e-mail não confirmado ou fora da lista: o MESMO 404 genérico
//      (SPEC 062 §2.4: a rota não pode revelar que existe);
//   2. só depois, `supabaseAdmin()` (service role) — nenhum dado de
//      `platform_*` é lido antes da autorização;
//   3. a regra de negócio mora em `admin/*-service.ts`; a rota só traduz
//      `ConsoleResult` em resposta.
// Mensagens de erro em inglês, com `code` estável (a tela traduz).
// ============================================================

import { after, NextResponse } from 'next/server';

import { indexPendingPlatformDocuments } from '../knowledge-indexing';
import { AFTER_INDEX_BATCH } from '@/lib/ai/ingest/limits';
import {
  notFoundResponse,
  toResponse,
  type ConsoleResult,
} from '@/lib/platform/console-result';
import { requirePlatformOwner } from '@/lib/platform/owner';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';
import { supabaseAdmin } from '@/lib/supabase/admin';

import { consoleAdminCtx, type AssistantAdminCtx } from './context';

interface RouteOptions {
  /** Aplica o balde `adminAction` por proprietário (escritas e chamadas que gastam o provedor). */
  rateLimit?: boolean;
}

/**
 * Autoriza o proprietário e entrega o contexto de serviço ao `handler`.
 * Qualquer falha de autorização vira o 404 genérico; qualquer exceção
 * inesperada vira 500 sem detalhe (o detalhe vai só para o log).
 */
export async function withAssistantAdmin(
  handler: (ctx: AssistantAdminCtx) => Promise<Response>,
  opts: RouteOptions = {}
): Promise<Response> {
  let owner: { email: string; userId: string };
  try {
    owner = await requirePlatformOwner();
  } catch {
    return notFoundResponse();
  }
  if (opts.rateLimit) {
    const limit = checkRateLimit(
      `platform-assistant:${owner.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);
  }
  try {
    return await handler(consoleAdminCtx(supabaseAdmin(), owner));
  } catch (err) {
    console.error(
      '[platform assistant] unexpected error:',
      err instanceof Error ? err.name : typeof err
    );
    return NextResponse.json(
      { error: 'Internal server error', code: 'internal_error' },
      { status: 500 }
    );
  }
}

/** Corpo JSON ou `undefined` (corpo ausente/ilegível vira erro de validação nos `parse*`). */
export async function readJson(request: Request): Promise<unknown> {
  return request.json().catch(() => undefined);
}

/** Traduz o resultado; em sucesso chama `onOk` (ex.: agendar indexação) antes de responder. */
export function respond<T>(
  result: ConsoleResult<T>,
  onOk?: (data: T) => void
): Response {
  if (result.ok && onOk) onOk(result.data);
  return toResponse(result);
}

/**
 * Indexa fora da requisição (como `scheduleIndexing` da base por conta). O
 * `after()` roda com service role; o que passar do lote fica `pending` para
 * a varredura do cron. Nunca lança.
 */
export function schedulePlatformIndexing(documentIds: string[]): void {
  const batch = documentIds.slice(0, AFTER_INDEX_BATCH);
  if (batch.length === 0) return;
  after(async () => {
    await indexPendingPlatformDocuments(supabaseAdmin(), batch);
  });
}
