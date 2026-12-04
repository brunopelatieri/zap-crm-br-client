// ============================================================
// Rotas internas de fluxo (`/api/flows/**`) sobre o serviço
// (`./service.ts`): o `ServiceCtx` de cada rota e a tradução do
// `ServiceError` para o JSON que o painel já lê.
//
// Cliente: leituras com o cliente de SESSÃO (a RLS da 039 em `flow_runs`
// esconde execuções de conversas que o agente não acessa — o service_role
// mostraria todas); escritas com service_role, como as rotas sempre
// fizeram. Em ambos o serviço filtra `account_id`, e o papel (`agent`
// para escrever) é conferido pela rota antes.
//
// Só para rotas de servidor: importa o cliente service_role.
// ============================================================

import { NextResponse } from 'next/server';

import type { AccountContext } from '@/lib/auth/account';
import { sessionServiceCtx } from '@/lib/service/context';
import { toInternalResponse } from '@/lib/service/respond';
import type { ServiceCtx } from '@/lib/service/types';

import { supabaseAdmin } from './admin-client';
import { FlowValidationError } from './service';

type AccountPick = Pick<
  AccountContext,
  'supabase' | 'accountId' | 'userId' | 'role'
>;

/** Leitura: cliente de sessão (RLS) + filtro de conta do serviço. */
export function flowsReadCtx(acct: AccountPick): ServiceCtx {
  return sessionServiceCtx(acct);
}

/** Escrita: service_role (o papel já foi conferido pela rota). */
export function flowsWriteCtx(acct: AccountPick): ServiceCtx {
  return { ...sessionServiceCtx(acct), db: supabaseAdmin() };
}

/**
 * `ServiceError` → JSON de hoje das rotas de fluxo:
 *   validação          { error: <mensagem da rota>, issues } (422 ou 400)
 *   not_found          404 { error: 'Not found' }
 *   bad_request,
 *   unknown_template   400 { error }
 *   canal, reativação  { error, code } com o status do serviço
 *   o resto            `toInternalResponse` (500 genérico sem texto do banco)
 */
export function toFlowsInternalResponse(err: unknown): NextResponse {
  if (err instanceof FlowValidationError) {
    return NextResponse.json(
      { error: err.internalMessage, issues: err.flowIssues },
      { status: err.internalStatus }
    );
  }
  return toInternalResponse(err, (e) => {
    if (e.code === 'not_found') {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    if (e.code === 'bad_request' || e.code === 'unknown_template') {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    if (e.code === 'internal') {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    return null;
  });
}
