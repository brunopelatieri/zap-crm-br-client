/**
 * A-17 pela API de plataforma: o proprietário não age sobre a própria
 * conta (SPEC 091 A-17; regra 8 do domínio `planos-quotas-admin`).
 *
 * No console, a guarda conhece UM proprietário (o da sessão). Uma chave
 * de plataforma é da plataforma, então a guarda aqui é mais larga, e
 * falha fechada:
 *
 *   1. a conta-alvo tem QUALQUER membro cujo e-mail está em
 *      `PLATFORM_OWNER_EMAILS` → recusa;
 *   2. `canBlockAccount` (`guards.ts`) com o criador da chave: a conta do
 *      perfil dele, ou a conta cujo dono tem o e-mail dele → recusa;
 *   3. não deu para ler os membros → recusa (500), nunca "deixa passar".
 *
 * Vale para bloquear, trocar plano, alterar vencimento, registrar
 * pagamento e aprovar solicitação. Desbloquear não passa por aqui, como
 * no console: a guarda existe para impedir que o proprietário se tranque
 * para fora, e desbloquear é o movimento inverso.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { fail, type ConsoleFailure } from './console-result';
import { canBlockAccount } from './guards';
import { isPlatformOwnerEmail } from './owner';
import { loadOwnerSelfRefs } from './owner-profile';

export interface ApiKeyOwnerRef {
  createdBy: string | null;
  createdByEmail: string;
}

export async function refuseOwnAccount(
  db: SupabaseClient,
  key: ApiKeyOwnerRef,
  accountId: string
): Promise<ConsoleFailure | null> {
  const { data, error } = await db
    .from('profiles')
    .select('email, account_role')
    .eq('account_id', accountId);
  if (error) {
    console.error(
      '[platform/api-self-guard] members read failed:',
      error.message
    );
    return fail(
      500,
      'guard_check_failed',
      'Could not check whether this account belongs to a platform owner'
    );
  }

  const members = (data ?? []) as {
    email: string | null;
    account_role: string;
  }[];
  const selfRefusal = fail(
    400,
    'self_account',
    'A platform owner cannot act on their own account through the platform API'
  );

  if (members.some((m) => isPlatformOwnerEmail(m.email))) return selfRefusal;

  const ownerAccountId = key.createdBy
    ? (await loadOwnerSelfRefs(db, key.createdBy)).ownerAccountId
    : null;
  const targetOwnerEmail =
    members.find((m) => m.account_role === 'owner')?.email ?? null;
  const guard = canBlockAccount({
    ownerEmail: key.createdByEmail,
    ownerAccountId,
    target: { accountId, ownerEmail: targetOwnerEmail },
  });
  return guard.ok ? null : selfRefusal;
}
