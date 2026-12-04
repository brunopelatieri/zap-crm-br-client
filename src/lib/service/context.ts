// ============================================================
// Camada de serviço — montar o `ServiceCtx` em cada porta, ator da
// atividade e o `dry_run` das escritas.
// ============================================================

import type { ActivityActor } from '@/lib/activity/record';
import type { AccountContext } from '@/lib/auth/account';
import type { ApiKeyContext } from '@/lib/auth/api-context';
import { resolveAuditUserId } from '@/lib/api/v1/contacts';

import { internalError } from './errors';
import type { ServiceActor, ServiceCtx, WriteOutcome } from './types';

/** Rota interna: cliente de sessão (RLS), ator `user` com o papel. */
export function sessionServiceCtx(
  ctx: Pick<AccountContext, 'supabase' | 'accountId' | 'userId' | 'role'>,
  opts: { name?: string | null } = {}
): ServiceCtx {
  return {
    db: ctx.supabase,
    accountId: ctx.accountId,
    actor: {
      kind: 'user',
      userId: ctx.userId,
      role: ctx.role,
      name: opts.name ?? null,
    },
  };
}

/**
 * `/api/v1`: cliente service_role da chave, ator `api` com o nome da
 * chave e o dono da conta como autor das linhas (o que a API já faz em
 * contatos e mensagens). Lança `ServiceError` 500 se o dono não resolver.
 */
export async function apiServiceCtx(
  key: Pick<ApiKeyContext, 'supabase' | 'accountId' | 'keyId' | 'keyName'>,
  opts: { dryRun?: boolean } = {}
): Promise<ServiceCtx> {
  let auditUserId: string;
  try {
    auditUserId = await resolveAuditUserId(key.supabase, key.accountId);
  } catch (err) {
    throw internalError('account owner could not be resolved', err);
  }
  return {
    db: key.supabase,
    accountId: key.accountId,
    actor: {
      kind: 'api',
      apiKeyId: key.keyId,
      apiKeyName: key.keyName,
      auditUserId,
    },
    dryRun: opts.dryRun ?? false,
  };
}

/** Ator do registro de atividade (`recordActivity`). */
export function toActivityActor(actor: ServiceActor): ActivityActor {
  if (actor.kind === 'api') {
    return { kind: 'api', keyId: actor.apiKeyId, keyName: actor.apiKeyName };
  }
  return {
    kind: 'user',
    userId: actor.userId,
    role: actor.role,
    name: actor.name ?? null,
  };
}

/** Quem vai em `user_id`/`created_by` de uma linha nova. */
export function auditUserIdOf(actor: ServiceActor): string {
  return actor.kind === 'api' ? actor.auditUserId : actor.userId;
}

/**
 * O fim de toda escrita de serviço. Dry run → devolve `wouldWrite` e NÃO
 * chama `write` (nem atividade, que fica dentro dele). Senão grava.
 */
export async function commitWrite<O, P>(
  ctx: Pick<ServiceCtx, 'dryRun'>,
  wouldWrite: P,
  write: () => Promise<O>
): Promise<WriteOutcome<O, P>> {
  if (ctx.dryRun) return { dryRun: true, wouldWrite };
  return { dryRun: false, value: await write() };
}

/** Rota interna: nunca roda dry run; o valor gravado. */
export function unwrapWritten<O>(outcome: WriteOutcome<O, unknown>): O {
  if (outcome.dryRun) {
    throw new Error('unwrapWritten: dry run outcome outside the public API');
  }
  return outcome.value;
}
