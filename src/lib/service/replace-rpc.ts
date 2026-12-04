// ============================================================
// Erros das RPCs de troca atômica da migração 114 (SPEC 090 Q-12/Q-13):
// `automation_steps_replace_for_account` e `flow_nodes_replace_for_account`.
//
//   42501 da RPC        → 404 (pai inexistente ou de outra conta)
//   55000               → 409 `invalid_state`, `details.reason: 'modified'`
//                         (fluxo ou automação mudou desde a leitura; Q-13
//                         e Q-24)
//   22023               → 400 `bad_request` (parâmetro que o servidor
//                         deixou passar; mensagem da RPC, em inglês, sem
//                         dado de linha)
//   PGRST202 / 42883    → 503 `internal`: a 114 não foi aplicada. 503, e
//                         não 500, porque o 503 libera o `Idempotency-Key`
//                         (um 500 ficaria guardado 24 h) e diz "tente de
//                         novo" — passa a funcionar quando o operador
//                         aplicar a migração. Sem caminho antigo de
//                         reserva: ele reabriria justamente a Q-12/Q-13.
//   quota               → `throwIfQuota`
//   resto               → 500 genérico (`internalError` loga só o code)
// ============================================================

import { internalError, invalidState, notFound, throwIfQuota } from './errors';
import { ServiceError } from './types';

type RpcError = { code?: string; message?: string } | null | undefined;

/** A RPC não existe no banco (migração 114 não aplicada). */
export function isMissingRpc(error: RpcError): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883';
}

/** Mensagem do 409 de quem leu um fluxo que mudou antes de gravar. */
export const FLOW_CHANGED_MESSAGE =
  'The flow changed since it was read; read it again and retry';

/** Mensagem do 409 de quem leu uma automação que mudou antes de gravar. */
export const AUTOMATION_CHANGED_MESSAGE =
  'The automation changed since it was read; read it again and retry';

/**
 * Erro de uma RPC da 114 → `ServiceError`. `resource` dá o texto do 404.
 * O 409 sai com `details.reason: 'modified'`; o serviço de fluxo relê a
 * linha e acrescenta o status atual (`details.status`).
 */
export function replaceRpcError(
  error: NonNullable<RpcError>,
  resource: 'Automation' | 'Flow',
  where: string
): ServiceError {
  // 42501 também é o "permission denied for function" do Postgres (grant
  // errado, cliente de sessão): isso é erro do servidor, não 404.
  if (
    error.code === '42501' &&
    !(error.message ?? '').toLowerCase().startsWith('permission denied')
  ) {
    return notFound(resource);
  }
  if (error.code === '55000') {
    return invalidState(
      resource === 'Flow' ? FLOW_CHANGED_MESSAGE : AUTOMATION_CHANGED_MESSAGE,
      { reason: 'modified' }
    );
  }
  if (error.code === '22023') {
    return new ServiceError(
      'bad_request',
      error.message || 'Malformed input',
      400
    );
  }
  if (isMissingRpc(error)) {
    console.error(
      `[service] ${where}: migration 114 not applied (${error.code}) — apply supabase/migrations/114_atomic_steps_nodes.sql`
    );
    return new ServiceError(
      'internal',
      'The server is not ready for this operation. Try again later.',
      503
    );
  }
  throwIfQuota(error);
  return internalError(where, error);
}
