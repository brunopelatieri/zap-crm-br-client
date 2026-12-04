// ============================================================
// Porta interna do serviço de automações (SPEC 090 F5, parte A).
//
// As rotas `src/app/api/automations/**` chamam `service.ts` e respondem
// com o MESMO JSON e status de antes da extração — a UI
// (`automation-builder.tsx`, `automations/page.tsx`) lê `error` e
// `issues` e não conhece `code` nesses casos:
//
//   validation_failed  400 { error, issues }       (o serviço diz 422: é da v1)
//   bad_request        400 { error }
//   not_found          404 { error: 'Not found' }
//   internal           500 { error }               (mensagem genérica; 503
//                                                   sem a migração 114)
//   demais             { ...details, error, code } (canal: 400/503 com code)
//
// `db` = service_role, como as rotas já escreviam (com `requireRole` antes
// e a conta filtrada à mão); o `GET` da lista passa o cliente de sessão.
// ============================================================

import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { AccountContext } from '@/lib/auth/account';
import { toInternalResponse } from '@/lib/service/respond';
import type { ServiceCtx, ServiceError } from '@/lib/service/types';

import { supabaseAdmin } from './admin-client';

export function automationsInternalCtx(
  account: Pick<AccountContext, 'accountId' | 'userId' | 'role'>,
  db: SupabaseClient = supabaseAdmin()
): ServiceCtx {
  return {
    db,
    accountId: account.accountId,
    actor: { kind: 'user', userId: account.userId, role: account.role },
  };
}

function mapAutomationError(err: ServiceError): NextResponse | null {
  switch (err.code) {
    case 'validation_failed':
      return NextResponse.json(
        { error: err.message, issues: err.details?.issues ?? [] },
        { status: 400 }
      );
    case 'bad_request':
      return NextResponse.json({ error: err.message }, { status: 400 });
    case 'not_found':
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    case 'internal':
      // 500, ou 503 quando a migração 114 falta (`replace-rpc.ts`).
      return NextResponse.json({ error: err.message }, { status: err.status });
    default:
      return null;
  }
}

/** Qualquer erro → resposta da rota interna de automações. */
export function toAutomationsInternalResponse(err: unknown): NextResponse {
  return toInternalResponse(err, mapAutomationError);
}
