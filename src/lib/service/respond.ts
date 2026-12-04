// ============================================================
// Camada de serviço — tradução de erro e resultado para cada porta.
//
//   v1        `toApiV1Response`  → { error: { code, message, details? } }
//             `respondV1Write`   → { data } ou a resposta de dry run de
//                                  `src/lib/api/v1/dry-run.ts`
//   interna   `toInternalResponse` → { error: message, code, ...details },
//             com `map` para a rota que já tem outro JSON (ex.: formulário
//             responde quota com 409 `QUOTA_EXCEEDED` — `mapFormsDbError`)
// ============================================================

import { NextResponse } from 'next/server';

import { toErrorResponse } from '@/lib/auth/account';
import { dryRunResponse, type ValidationIssue } from '@/lib/api/v1/dry-run';
import { fail, ok, toApiErrorResponse } from '@/lib/api/v1/respond';

import { isServiceError } from './errors';
import type { ServiceCtx, ServiceError, WriteOutcome } from './types';

/**
 * Qualquer erro → envelope da `/api/v1`. `ServiceError` mantém código,
 * status e `details`; `ApiError` (guardas da rota) segue
 * `toApiErrorResponse`; o resto vira 500 `internal` sem vazar texto.
 */
export function toApiV1Response(err: unknown): NextResponse {
  if (isServiceError(err)) {
    return fail(err.code, err.message, err.status, undefined, err.details);
  }
  return toApiErrorResponse(err);
}

function issuesOf(err: ServiceError): ValidationIssue[] {
  const issues = err.details?.issues;
  return Array.isArray(issues) ? (issues as ValidationIssue[]) : [];
}

/**
 * Responde uma escrita de serviço na v1, com o formato de dry run de
 * `dry-run.ts`:
 *   dry run, válido   → 200 { data: { dry_run, valid: true, would_write, issues: [] } }
 *   dry run, inválido → 200 { data: { dry_run, valid: false, would_write: null, issues } }
 *   real              → `status` (padrão 200) { data: value }
 *   erro              → `toApiV1Response`
 * Recebe o MESMO `ctx` que o serviço: o dry run tem uma fonte só
 * (`ctx.dryRun`), e a rota não consegue pedir dry run aqui e esquecer de
 * passá-lo ao serviço. Nunca lança: compõe com `withIdempotency`.
 */
export async function respondV1Write<O, P>(
  ctx: Pick<ServiceCtx, 'dryRun'>,
  run: () => Promise<WriteOutcome<O, P>>,
  opts: { status?: number } = {}
): Promise<NextResponse> {
  const dryRun = ctx.dryRun === true;
  try {
    const outcome = await run();
    if (outcome.dryRun) {
      return dryRunResponse({ ok: true, value: outcome.wouldWrite });
    }
    if (dryRun) {
      // Serviço que não passou por `commitWrite`: gravou num dry run. A
      // resposta diz a verdade (gravou); o log aponta o serviço a corrigir.
      console.error(
        '[service] dry run requested but the service wrote: use commitWrite'
      );
    }
    return ok(outcome.value, opts.status ?? 200);
  } catch (err) {
    if (dryRun && isServiceError(err) && err.code === 'validation_failed') {
      return dryRunResponse({ ok: false, issues: issuesOf(err) });
    }
    return toApiV1Response(err);
  }
}

/**
 * Qualquer erro → JSON da rota interna, sem mudar a UI. `ServiceError`
 * vira `{ error: message, code, ...details }` com o status dele, salvo se
 * `map` devolver outra resposta (rota com contrato próprio). Erros de
 * autenticação/papel seguem `toErrorResponse`; o resto, 500 genérico.
 */
export function toInternalResponse(
  err: unknown,
  map?: (err: ServiceError) => NextResponse | null | undefined
): NextResponse {
  if (isServiceError(err)) {
    const mapped = map?.(err);
    if (mapped) return mapped;
    return NextResponse.json(
      { ...(err.details ?? {}), error: err.message, code: err.code },
      { status: err.status }
    );
  }
  return toErrorResponse(err);
}
