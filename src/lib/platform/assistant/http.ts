// ============================================================
// Respostas HTTP comuns das rotas `/api/assistant/**` (SPEC 091 F3).
// Mensagens em inglês (regra de `/api/**`); o widget traduz pelo `code`.
// ============================================================

import { NextResponse } from 'next/server';

import { UnauthorizedError, toErrorResponse } from '@/lib/auth/account';

import { AssistantNotFoundError } from './session';

/** 404 uniforme (A-18): nunca diz por quê. */
export function assistantNotFound(): NextResponse {
  return NextResponse.json({ error: 'Not found' }, { status: 404 });
}

/** Sem sessão = 401; recusa do assistente = 404; o resto = 500 sem detalhe. */
export function assistantErrorResponse(err: unknown): NextResponse {
  if (err instanceof AssistantNotFoundError) return assistantNotFound();
  if (err instanceof UnauthorizedError) return toErrorResponse(err);
  console.error(
    '[platform assistant] route failed:',
    err instanceof Error ? err.message : 'unknown'
  );
  return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
}
