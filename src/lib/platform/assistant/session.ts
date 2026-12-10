// ============================================================
// Quem fala com o assistente (SPEC 091 A-4, A-18).
//
// Toda rota `/api/assistant/**` começa aqui. Conta, usuário e papel vêm da
// SESSÃO (cookie), nunca do corpo da requisição. Regra A-18: enquanto o
// assistente não existe para quem pergunta — desligado, sem chave, conta ou
// usuário bloqueado, papel abaixo de admin —, a resposta é um 404 uniforme
// que não diz qual dos motivos vale. Só "sem sessão" é 401 (é o que o
// middleware e o navegador já tratam para todo o painel).
//
// Na mensagem, o plano com o recurso e a quota são decididos no banco
// (`claimAssistantMessage`), porque aí também é atômico. As rotas que não
// fazem claim (fios, escalada) conferem o plano com `resolveAssistantInPlan`.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  AccountBlockedError,
  ForbiddenError,
  UnauthorizedError,
  getCurrentAccount,
  type AccountContext,
} from '@/lib/auth/account';
import { hasMinRole, type AccountRole } from '@/lib/auth/roles';

import { getAccountPlan } from '@/lib/plans/account-plan';

import { isPlatformAssistantAvailable } from './config';
import { planIncludesAssistant } from './plan';

/** O assistente não existe para quem pergunta (A-18): a rota devolve 404. */
export class AssistantNotFoundError extends Error {
  readonly status = 404;
  constructor() {
    super('Not found');
    this.name = 'AssistantNotFoundError';
  }
}

export interface AssistantContext {
  /** Cliente da SESSÃO (RLS). Os diagnósticos leem só com ele. */
  supabase: SupabaseClient;
  accountId: string;
  userId: string;
  role: AccountRole;
  account: { id: string; name: string };
  /** Nome do usuário (mascarado em todo texto do assistente). */
  userName: string | null;
  /**
   * E-mail CONFIRMADO do login (`auth.users`), ou null. Vai no evento de
   * escalada, nunca ao provedor (SPEC 091 S-3: nunca `profiles.email`).
   */
  userEmail: string | null;
}

export interface SessionDeps {
  getAccount?: () => Promise<AccountContext>;
  isAvailable?: () => Promise<boolean>;
}

/** Papel mínimo para usar o assistente (A-4). */
export const ASSISTANT_MIN_ROLE: AccountRole = 'admin';

async function loadProfileName(ctx: AccountContext): Promise<string | null> {
  try {
    const { data } = await ctx.supabase
      .from('profiles')
      .select('full_name')
      .eq('user_id', ctx.userId)
      .maybeSingle();
    const row = data as { full_name?: unknown } | null;
    return typeof row?.full_name === 'string' ? row.full_name : null;
  } catch {
    return null;
  }
}

/**
 * Só a sessão: sem sessão = `UnauthorizedError` (401); conta/usuário
 * bloqueado ou perfil sem conta = `AssistantNotFoundError`. Não confere
 * papel nem se o assistente está ligado — é o gate do `DELETE` do próprio
 * fio (direito de eliminação, decisão 9 do controle).
 */
export async function resolveAssistantSession(
  deps: SessionDeps = {}
): Promise<AssistantContext> {
  let ctx: AccountContext;
  try {
    ctx = await (deps.getAccount ?? getCurrentAccount)();
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    if (err instanceof AccountBlockedError || err instanceof ForbiddenError) {
      throw new AssistantNotFoundError();
    }
    throw err;
  }
  const userName = await loadProfileName(ctx);
  return {
    supabase: ctx.supabase,
    accountId: ctx.accountId,
    userId: ctx.userId,
    role: ctx.role,
    account: ctx.account,
    userName,
    // S-3: o e-mail do LOGIN (auth.users, confirmado), nunca
    // `profiles.email` — esse o próprio usuário reescreve pelo supabase-js.
    userEmail: ctx.verifiedEmail ?? null,
  };
}

/**
 * Sessão + papel owner/admin + assistente ligado (A-18). Qualquer recusa
 * vira `AssistantNotFoundError`, exceto "sem sessão" (401).
 */
export async function resolveAssistantContext(
  deps: SessionDeps = {}
): Promise<AssistantContext> {
  const ctx = await resolveAssistantSession(deps);
  if (!hasMinRole(ctx.role, ASSISTANT_MIN_ROLE)) {
    throw new AssistantNotFoundError();
  }
  const available = await (deps.isAvailable ?? isPlatformAssistantAvailable)();
  if (!available) throw new AssistantNotFoundError();
  return ctx;
}

/**
 * `resolveAssistantContext` + plano com `platform_assistant_enabled` (A-18),
 * para as rotas que não passam pelo claim (listar/ler fio, escalar). Plano
 * sem o recurso ou falha ao ler o plano = 404 uniforme.
 */
export async function resolveAssistantInPlan(
  deps: SessionDeps & {
    loadPlan?: typeof getAccountPlan;
  } = {}
): Promise<AssistantContext> {
  const ctx = await resolveAssistantContext(deps);
  let included = false;
  try {
    const snap = await (deps.loadPlan ?? getAccountPlan)(
      ctx.accountId,
      ctx.supabase
    );
    included = planIncludesAssistant(
      snap.plan,
      snap.accountPlan.limitOverrides
    );
  } catch {
    included = false;
  }
  if (!included) throw new AssistantNotFoundError();
  return ctx;
}
