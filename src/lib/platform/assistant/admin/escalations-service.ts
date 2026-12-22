// ============================================================
// Escaladas do assistente, lado do proprietário (SPEC 091 A-10, S-1).
//
// Lista e "resolver". A F0 §3.1 promete apagar a escalada 90 dias DEPOIS de
// resolvida; sem esta ação nada gravava `resolved_at` e a escalada (resumo,
// usuário, conta) ficava para sempre (achado S-1 da revisão de segurança).
// A purga (118, corrigida na 121) ainda tem uma rede de segurança para a
// escalada esquecida: aberta há 180 dias, ou aberta e sem fio há 90.
//
// O console (`/api/platform/assistant/escalations`) e a API de plataforma
// (`/api/platform/v1/assistant/escalations`) chamam ESTAS funções; só o
// `actor` da auditoria muda (`console:<email>` × `api:<prefixo>`).
//
// O que sai: resumo JÁ mascarado (gravado assim pela F3), conta, datas,
// origem e estado. Nunca e-mail nem nome de quem pediu (o `user_id` basta
// para agrupar; o e-mail foi só no aviso ao suporte). O texto é dado de
// usuário e da IA: quem exibe o trata como TEXTO, nunca HTML.
// ============================================================

import { isUuid } from '@/lib/api/uuid';
import { writePlatformAudit } from '@/lib/platform/audit';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import { isPlainObject, type AssistantAdminCtx } from './context';

export const ESCALATIONS_TABLE = 'platform_assistant_escalations';
const RESOLVE_RPC = 'resolve_platform_assistant_escalation';

export const ESCALATIONS_DEFAULT_LIMIT = 25;
export const ESCALATIONS_MAX_LIMIT = 100;

export const ESCALATION_STATES = ['open', 'resolved', 'all'] as const;
export type EscalationStateFilter = (typeof ESCALATION_STATES)[number];

const SELECT =
  'id, account_id, user_id, thread_id, source, locale, summary, created_at, resolved_at, accounts:account_id (name)';

export interface EscalationItem {
  id: string;
  account_id: string;
  /** Nome da conta; null se não foi possível ler (a conta excluída leva a escalada junto). */
  account_name: string | null;
  /** null quando o usuário foi excluído (SET NULL). */
  user_id: string | null;
  /** null quando o usuário apagou a conversa (SET NULL). */
  thread_id: string | null;
  source: 'user' | 'assistant';
  locale: string | null;
  /** Resumo mascarado. Texto puro: quem exibe NÃO o trata como HTML. */
  summary: string;
  state: 'open' | 'resolved';
  created_at: string;
  resolved_at: string | null;
}

interface EscalationRow {
  id: string;
  account_id: string;
  user_id: string | null;
  thread_id: string | null;
  source: 'user' | 'assistant';
  locale: string | null;
  summary: string | null;
  created_at: string;
  resolved_at: string | null;
  accounts?: { name: string } | { name: string }[] | null;
}

function toItem(r: EscalationRow): EscalationItem {
  const account = Array.isArray(r.accounts) ? r.accounts[0] : r.accounts;
  return {
    id: r.id,
    account_id: r.account_id,
    account_name: account?.name ?? null,
    user_id: r.user_id ?? null,
    thread_id: r.thread_id ?? null,
    source: r.source === 'assistant' ? 'assistant' : 'user',
    locale: r.locale ?? null,
    summary: typeof r.summary === 'string' ? r.summary : '',
    state: r.resolved_at ? 'resolved' : 'open',
    created_at: r.created_at,
    resolved_at: r.resolved_at ?? null,
  };
}

export interface EscalationListInput {
  state: EscalationStateFilter;
  limit: number;
  offset: number;
}

/** Querystring do `GET /escalations`. Valor inválido é erro, não padrão silencioso. */
export function parseEscalationListQuery(
  params: URLSearchParams
): ConsoleResult<EscalationListInput> {
  const out: EscalationListInput = {
    state: 'open',
    limit: ESCALATIONS_DEFAULT_LIMIT,
    offset: 0,
  };
  const state = params.get('state');
  if (state !== null) {
    if (!(ESCALATION_STATES as readonly string[]).includes(state)) {
      return fail(
        400,
        'bad_request',
        `'state' must be one of: ${ESCALATION_STATES.join(', ')}`
      );
    }
    out.state = state as EscalationStateFilter;
  }
  const limit = params.get('limit');
  if (limit !== null) {
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > ESCALATIONS_MAX_LIMIT) {
      return fail(
        400,
        'bad_request',
        `'limit' must be an integer between 1 and ${ESCALATIONS_MAX_LIMIT}`
      );
    }
    out.limit = n;
  }
  const offset = params.get('offset');
  if (offset !== null) {
    const n = Number(offset);
    if (!Number.isInteger(n) || n < 0 || n > 100_000) {
      return fail(
        400,
        'bad_request',
        "'offset' must be a non-negative integer"
      );
    }
    out.offset = n;
  }
  return { ok: true, data: out };
}

export async function listEscalations(
  ctx: AssistantAdminCtx,
  input: EscalationListInput
): Promise<ConsoleResult<{ escalations: EscalationItem[]; hasMore: boolean }>> {
  let query = ctx.db
    .from(ESCALATIONS_TABLE)
    .select(SELECT)
    .order('created_at', { ascending: false })
    .range(input.offset, input.offset + input.limit);
  if (input.state === 'open') query = query.is('resolved_at', null);
  else if (input.state === 'resolved') {
    query = query.not('resolved_at', 'is', null);
  }
  const { data, error } = await query;
  if (error) {
    return fail(500, 'internal_error', 'Failed to load the escalations');
  }
  const rows = (data ?? []) as unknown as EscalationRow[];
  return {
    ok: true,
    data: {
      escalations: rows.slice(0, input.limit).map(toItem),
      hasMore: rows.length > input.limit,
    },
  };
}

/**
 * Corpo do `PATCH /escalations/{id}`: só `{ "resolved": true }`. Reabrir
 * não existe (a escalada nova do mesmo fio nasce pelo widget, e o índice
 * de uma aberta por fio ficaria ambíguo).
 */
export function parseEscalationPatch(
  body: unknown
): ConsoleResult<{ resolved: true }> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const k of Object.keys(body)) {
    if (k !== 'resolved') {
      return fail(400, 'bad_request', `'${k}' is not accepted here`);
    }
  }
  if (body.resolved !== true) {
    return fail(
      400,
      'bad_request',
      'Send { "resolved": true }: an escalation can only be resolved, never reopened'
    );
  }
  return { ok: true, data: { resolved: true } };
}

/** Linha que `resolve_platform_assistant_escalation` (121) devolve. */
interface ResolveRpcRow {
  outcome: 'ok' | 'not_found';
  changed: boolean;
  threadClosed: boolean;
  accountId: string | null;
  threadId: string | null;
}

function parseResolveRow(data: unknown): ResolveRpcRow | null {
  const raw = Array.isArray(data) ? data[0] : data;
  if (!isPlainObject(raw)) return null;
  if (raw.outcome !== 'ok' && raw.outcome !== 'not_found') return null;
  return {
    outcome: raw.outcome,
    changed: raw.changed === true,
    threadClosed: raw.thread_closed === true,
    accountId: isUuid(raw.esc_account_id) ? raw.esc_account_id : null,
    threadId: isUuid(raw.esc_thread_id) ? raw.esc_thread_id : null,
  };
}

/**
 * Marca a escalada como resolvida (a partir daí a retenção de 90 dias
 * corre) e fecha o fio, se ele ainda está `escalated` e não restou outra
 * escalada aberta nele. Idempotente: já resolvida devolve `changed: false`,
 * sem auditoria nova. Auditoria só com ids — nunca o resumo.
 *
 * Tudo numa RPC (migração 121, CR-3): antes eram duas instruções, e um novo
 * pedido de suporte entre elas deixava uma escalada ABERTA num fio `closed`,
 * que o widget esconde. A RPC trava o fio primeiro, como a escalada e a purga.
 */
export async function resolveEscalation(
  ctx: AssistantAdminCtx,
  input: { id: string }
): Promise<ConsoleResult<{ escalation: EscalationItem; changed: boolean }>> {
  if (!isUuid(input.id)) {
    return fail(404, 'not_found', 'Escalation not found');
  }

  const { data, error } = await ctx.db.rpc(RESOLVE_RPC, {
    p_escalation_id: input.id,
  });
  if (error) {
    return fail(500, 'internal_error', 'Failed to resolve the escalation');
  }
  const result = parseResolveRow(data);
  if (!result) {
    return fail(500, 'internal_error', 'Failed to resolve the escalation');
  }
  if (result.outcome === 'not_found') {
    return fail(404, 'not_found', 'Escalation not found');
  }

  const { data: existing, error: readErr } = await ctx.db
    .from(ESCALATIONS_TABLE)
    .select(SELECT)
    .eq('id', input.id)
    .maybeSingle();
  if (readErr) {
    return fail(500, 'internal_error', 'Failed to load the escalation');
  }
  // Apagada pela retenção entre a RPC e a leitura.
  if (!existing) return fail(404, 'not_found', 'Escalation not found');
  const row = existing as unknown as EscalationRow;

  if (!result.changed) {
    return { ok: true, data: { escalation: toItem(row), changed: false } };
  }

  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.escalation.resolve',
    accountId: result.accountId ?? row.account_id,
    payload: {
      escalationId: row.id,
      threadId: result.threadId,
      threadClosed: result.threadClosed,
    },
  });

  return { ok: true, data: { escalation: toItem(row), changed: true } };
}
