// ============================================================
// Porta única das conversas do assistente (SPEC 091 F3, A-11).
//
// As tabelas `platform_assistant_threads/messages/escalations` não têm
// policy (115/117): só o service role lê e escreve. Por isso TODA função
// daqui recebe o dono — `{accountId, userId}`, os dois vindos da SESSÃO — e
// filtra pelos DOIS. Um admin da mesma conta não vê o fio de outro admin; um
// id de fio de outra conta é "não encontrado", igual a um id que não existe.
//
// A escrita do turno é UMA RPC (`record_platform_assistant_turn`), que
// confere o dono de novo no banco e grava fio, mensagens e uso juntos.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import type { AiProvider, AiUsage, ChatMessage } from '@/lib/ai/types';

import { parseAssistantSources, type AssistantSource } from './citations';
import { loadThreadFeedback, type MessageFeedback } from './feedback';
import { ASSISTANT_HISTORY_MESSAGES } from './limits';
import { parseAssistantActions, type AssistantAction } from './screen/actions';
import type { TurnTelemetry } from './telemetry';

export const THREADS_TABLE = 'platform_assistant_threads';
export const MESSAGES_TABLE = 'platform_assistant_messages';
export const ESCALATIONS_TABLE = 'platform_assistant_escalations';
export const RECORD_TURN_RPC = 'record_platform_assistant_turn';

/** Mensagens por fio (pergunta + resposta = 2). Espelho do padrão da RPC (117). */
export const MAX_MESSAGES_PER_THREAD = 40;
/** Mensagens anteriores que vão ao modelo como histórico (S-2: `limits.ts`). */
export const HISTORY_MESSAGES = ASSISTANT_HISTORY_MESSAGES;
/** Fios na lista do widget. */
export const THREADS_LIST_LIMIT = 20;

export interface ThreadOwner {
  accountId: string;
  userId: string;
}

export type ThreadStatus = 'open' | 'escalated' | 'closed';

export interface ThreadSummary {
  id: string;
  title: string | null;
  status: ThreadStatus;
  lastMessageAt: string | null;
  createdAt: string;
}

export type StoredSource = AssistantSource;

export interface ThreadMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: StoredSource[];
  /** Botões da resposta (SPEC 093 E-12), reconferidos no catálogo de hoje. */
  actions: AssistantAction[];
  createdAt: string;
}

type Db = Pick<SupabaseClient, 'from' | 'rpc'>;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

function asStatus(v: unknown): ThreadStatus {
  return v === 'escalated' || v === 'closed' ? v : 'open';
}

interface ThreadRow {
  id: string;
  title: string | null;
  status: string | null;
  last_message_at: string | null;
  created_at: string;
}

function toSummary(row: ThreadRow): ThreadSummary {
  return {
    id: row.id,
    title: row.title ?? null,
    status: asStatus(row.status),
    lastMessageAt: row.last_message_at ?? null,
    createdAt: row.created_at,
  };
}

/**
 * As fontes gravadas: citadas (`n`, seção e documento, SPEC 093 §5.3) ou só
 * com título (linha antiga ou resposta sem citação, no máximo 5).
 */
export function toStoredSources(raw: unknown): StoredSource[] {
  return parseAssistantSources(raw);
}

/** Fios do usuário NESTA conta, mais recentes primeiro. */
export async function listThreads(
  db: Db,
  owner: ThreadOwner,
  limit = THREADS_LIST_LIMIT
): Promise<ThreadSummary[]> {
  const { data, error } = await db
    .from(THREADS_TABLE)
    .select('id, title, status, last_message_at, created_at')
    .eq('account_id', owner.accountId)
    .eq('user_id', owner.userId)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .limit(Math.max(1, Math.min(limit, 50)));
  if (error) throw error;
  return ((data ?? []) as ThreadRow[]).map(toSummary);
}

/** O fio, se for do dono; senão null (inexistente e alheio são iguais). */
export async function getThread(
  db: Db,
  owner: ThreadOwner,
  threadId: string
): Promise<ThreadSummary | null> {
  if (!isUuid(threadId)) return null;
  const { data, error } = await db
    .from(THREADS_TABLE)
    .select('id, title, status, last_message_at, created_at')
    .eq('id', threadId)
    .eq('account_id', owner.accountId)
    .eq('user_id', owner.userId)
    .maybeSingle();
  if (error) throw error;
  return data ? toSummary(data as ThreadRow) : null;
}

/** Quantas mensagens o fio (já conferido como do dono) tem. */
export async function countMessages(
  db: Db,
  owner: ThreadOwner,
  threadId: string
): Promise<number> {
  const { count, error } = await db
    .from(MESSAGES_TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('thread_id', threadId)
    .eq('account_id', owner.accountId);
  if (error) throw error;
  return count ?? 0;
}

interface MessageRow {
  id: string;
  role: string;
  content: string;
  sources: unknown;
  actions: unknown;
  created_at: string;
}

/**
 * Mensagens user/assistant do fio, mais antigas primeiro (as `tool` não
 * saem). O fio tem de ter sido conferido com `getThread` antes; o filtro
 * por conta repete a defesa.
 *
 * Pergunta e resposta saem da mesma transação (RPC) com o MESMO
 * `created_at`, e o `id` é sorteado: o empate é desfeito pelo `role`. A
 * consulta vai do mais novo ao mais antigo, por isso aqui `assistant` vem
 * antes de `user`; o `reverse` devolve pergunta → resposta.
 */
export async function listMessages(
  db: Db,
  owner: ThreadOwner,
  threadId: string,
  limit = MAX_MESSAGES_PER_THREAD
): Promise<ThreadMessage[]> {
  const { data, error } = await db
    .from(MESSAGES_TABLE)
    .select('id, role, content, sources, actions, created_at')
    .eq('thread_id', threadId)
    .eq('account_id', owner.accountId)
    .in('role', ['user', 'assistant'])
    .order('created_at', { ascending: false })
    .order('role', { ascending: true })
    .order('id', { ascending: false })
    .limit(Math.max(1, limit));
  if (error) throw error;
  return ((data ?? []) as MessageRow[]).reverse().map((r) => ({
    id: r.id,
    role: r.role === 'assistant' ? 'assistant' : 'user',
    content: r.content,
    sources: toStoredSources(r.sources),
    actions: r.role === 'assistant' ? parseAssistantActions(r.actions) : [],
    createdAt: r.created_at,
  }));
}

export type ThreadMessageWithFeedback = ThreadMessage & {
  /** A nota do dono nesta resposta (SPEC 093 §5.3); null nas perguntas. */
  feedback: MessageFeedback | null;
};

/**
 * `listMessages` com a nota de cada mensagem, para o widget. O histórico que
 * vai ao modelo não precisa dela e não paga a consulta a mais.
 */
export async function listMessagesWithFeedback(
  db: Db,
  owner: ThreadOwner,
  threadId: string
): Promise<ThreadMessageWithFeedback[]> {
  const [messages, feedback] = await Promise.all([
    listMessages(db, owner, threadId),
    loadThreadFeedback(db, owner, threadId),
  ]);
  return messages.map((m) => ({
    ...m,
    feedback: feedback.get(m.id) ?? null,
  }));
}

/** Histórico para o modelo: as últimas `HISTORY_MESSAGES`, já mascaradas no banco. */
export async function loadHistory(
  db: Db,
  owner: ThreadOwner,
  threadId: string
): Promise<ChatMessage[]> {
  const msgs = await listMessages(db, owner, threadId, HISTORY_MESSAGES);
  return msgs.map((m) => ({ role: m.role, content: m.content }));
}

/**
 * Apaga o fio do dono (mensagens saem em cascata; escaladas ficam com
 * `thread_id` NULL, 117). `deleted: false` = não é do dono ou não existe.
 * `escalationKept`: havia escalada — o resumo já enviado ao suporte fica.
 */
export async function deleteThread(
  db: Db,
  owner: ThreadOwner,
  threadId: string
): Promise<{ deleted: boolean; escalationKept: boolean }> {
  if (!isUuid(threadId)) return { deleted: false, escalationKept: false };
  const { count: escalations, error: escErr } = await db
    .from(ESCALATIONS_TABLE)
    .select('id', { count: 'exact', head: true })
    .eq('thread_id', threadId)
    .eq('account_id', owner.accountId);
  if (escErr) throw escErr;
  const { data, error } = await db
    .from(THREADS_TABLE)
    .delete()
    .eq('id', threadId)
    .eq('account_id', owner.accountId)
    .eq('user_id', owner.userId)
    .select('id');
  if (error) throw error;
  const deleted = Array.isArray(data) && data.length > 0;
  return { deleted, escalationKept: deleted && (escalations ?? 0) > 0 };
}

export interface RecordTurnArgs {
  owner: ThreadOwner;
  /** null = cria o fio. */
  threadId: string | null;
  /** Já mascarado (≤ 80). */
  title: string;
  /** Já mascarados. */
  userText: string;
  assistantText: string;
  sources: StoredSource[];
  /** Rastro sem argumentos nem resultados: `{name, status}`. */
  toolCalls: { name: string; status: string }[];
  provider: AiProvider;
  model: string;
  usage: AiUsage | null;
  steps: number;
  /** SPEC 093 E-12 (migração 128): nome e argumento, já validados. */
  actions?: AssistantAction[];
  /** SPEC 093 E-15 (migração 128): só ids, números e listas fechadas. */
  telemetry?: TurnTelemetry;
}

export type RecordTurnResult =
  | { outcome: 'ok'; threadId: string; messageId: string }
  | { outcome: 'thread_not_found' | 'thread_full' | 'error' };

/** Grava o turno numa transação (RPC). Nunca lança. */
export async function recordTurn(
  db: Db,
  args: RecordTurnArgs
): Promise<RecordTurnResult> {
  const u = args.usage;
  try {
    const { data, error } = await db.rpc(RECORD_TURN_RPC, {
      p_account_id: args.owner.accountId,
      p_user_id: args.owner.userId,
      p_thread_id: args.threadId,
      p_title: args.title,
      p_user_text: args.userText,
      p_assistant_text: args.assistantText,
      p_sources: args.sources,
      p_tool_calls: args.toolCalls,
      p_provider: args.provider,
      p_model: args.model,
      p_prompt_tokens: Math.max(0, Math.floor(u?.promptTokens ?? 0)),
      p_completion_tokens: Math.max(0, Math.floor(u?.completionTokens ?? 0)),
      p_total_tokens: Math.max(0, Math.floor(u?.totalTokens ?? 0)),
      p_cost_usd: u?.costUsd ?? null,
      p_steps: Math.max(0, Math.floor(args.steps)),
      p_max_messages: MAX_MESSAGES_PER_THREAD,
      ...(args.actions?.length ? { p_actions: args.actions } : {}),
      ...(args.telemetry ? { p_telemetry: args.telemetry } : {}),
    });
    if (error) {
      console.error(
        '[platform assistant] record turn failed:',
        (error as { code?: string }).code ?? 'unknown'
      );
      return { outcome: 'error' };
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<
      string,
      unknown
    > | null;
    if (
      row?.outcome === 'ok' &&
      isUuid(row.thread_id) &&
      isUuid(row.message_id)
    ) {
      return {
        outcome: 'ok',
        threadId: row.thread_id,
        messageId: row.message_id,
      };
    }
    if (row?.outcome === 'thread_not_found' || row?.outcome === 'thread_full') {
      return { outcome: row.outcome };
    }
    return { outcome: 'error' };
  } catch (err) {
    console.error(
      '[platform assistant] record turn threw:',
      err instanceof Error ? err.message : 'unknown'
    );
    return { outcome: 'error' };
  }
}
