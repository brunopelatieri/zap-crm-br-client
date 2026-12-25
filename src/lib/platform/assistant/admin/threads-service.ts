// ============================================================
// Conversas do assistente, lado do console (SPEC 091 A-11, §5.3).
// SOMENTE LEITURA: o proprietário lista e lê para melhorar a base e o
// prompt; não há rota que escreva ou apague conversa aqui (a marca de
// revisão da SPEC 093 é outra tabela, `review-service.ts`).
//
// O texto das mensagens é dado do usuário e da IA: sai como string e a tela
// o renderiza como TEXTO (nunca HTML). Esta camada não o interpreta.
// Retenção de 90 dias e mascaramento são da F3 (quem grava).
// ============================================================

import { isUuid } from '@/lib/api/uuid';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import {
  FEEDBACK_TABLE,
  toFeedbackRating,
  toFeedbackReason,
  type FeedbackRating,
  type MessageFeedback,
} from '../feedback';
import type { AssistantAdminCtx } from './context';
import type { MessageReview } from './review-service';
import { REVIEW_VERDICTS, type ReviewVerdict } from './shared';

export const THREADS_TABLE = 'platform_assistant_threads';
export const MESSAGES_TABLE = 'platform_assistant_messages';
const REVIEWS_TABLE = 'platform_assistant_reviews';
const USAGE_TABLE = 'platform_assistant_usage';

/** Filtro `outcome`: os valores do CHECK da 128. */
export const THREAD_OUTCOMES = [
  'answered',
  'not_covered',
  'provider_failed',
  'record_failed',
] as const;
export type ThreadOutcome = (typeof THREAD_OUTCOMES)[number];

export const THREADS_DEFAULT_LIMIT = 25;
export const THREADS_MAX_LIMIT = 100;
/** Mensagens devolvidas por conversa (o CHECK do banco limita cada uma a 32 mil caracteres). */
export const THREAD_MESSAGES_LIMIT = 500;

export const THREAD_STATUSES = ['open', 'escalated', 'closed'] as const;
export type ThreadStatus = (typeof THREAD_STATUSES)[number];

export interface ThreadListItem {
  id: string;
  account_id: string;
  /** Nome da conta; null se a conta já não existe (a cascata a leva junto). */
  account_name: string | null;
  user_id: string;
  user_name: string | null;
  status: ThreadStatus;
  escalated_at: string | null;
  last_message_at: string | null;
  created_at: string;
}

export interface ThreadListInput {
  /** Só as escaladas. Tem precedência sobre `status`. */
  escalated?: boolean;
  status?: ThreadStatus;
  /** Conversas com ao menos um voto assim (SPEC 093 §5.8). */
  rating?: FeedbackRating;
  /** Conversas com ao menos um turno com este desfecho. */
  outcome?: ThreadOutcome;
  /** Conversas com ao menos uma resposta marcada assim. */
  review?: ReviewVerdict;
  limit: number;
  offset: number;
}

/** Querystring do `GET /threads`. Valor inválido é erro, não padrão silencioso. */
export function parseThreadListQuery(
  params: URLSearchParams
): ConsoleResult<ThreadListInput> {
  const out: ThreadListInput = { limit: THREADS_DEFAULT_LIMIT, offset: 0 };
  const escalated = params.get('escalated');
  if (escalated !== null) {
    if (escalated !== 'true' && escalated !== 'false') {
      return fail(400, 'bad_request', "'escalated' must be true or false");
    }
    out.escalated = escalated === 'true';
  }
  const status = params.get('status');
  if (status !== null) {
    if (!(THREAD_STATUSES as readonly string[]).includes(status)) {
      return fail(
        400,
        'bad_request',
        `'status' must be one of: ${THREAD_STATUSES.join(', ')}`
      );
    }
    out.status = status as ThreadStatus;
  }
  const rating = params.get('rating');
  if (rating !== null) {
    if (rating !== 'up' && rating !== 'down') {
      return fail(400, 'bad_request', "'rating' must be up or down");
    }
    out.rating = rating;
  }
  const outcome = params.get('outcome');
  if (outcome !== null) {
    if (!(THREAD_OUTCOMES as readonly string[]).includes(outcome)) {
      return fail(
        400,
        'bad_request',
        `'outcome' must be one of: ${THREAD_OUTCOMES.join(', ')}`
      );
    }
    out.outcome = outcome as ThreadOutcome;
  }
  const review = params.get('review');
  if (review !== null) {
    if (!(REVIEW_VERDICTS as readonly string[]).includes(review)) {
      return fail(
        400,
        'bad_request',
        `'review' must be one of: ${REVIEW_VERDICTS.join(', ')}`
      );
    }
    out.review = review as ReviewVerdict;
  }
  const limit = params.get('limit');
  if (limit !== null) {
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 1 || n > THREADS_MAX_LIMIT) {
      return fail(
        400,
        'bad_request',
        `'limit' must be an integer between 1 and ${THREADS_MAX_LIMIT}`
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

export async function listAssistantThreads(
  ctx: AssistantAdminCtx,
  input: ThreadListInput
): Promise<ConsoleResult<{ threads: ThreadListItem[]; hasMore: boolean }>> {
  // Filtro por tabela relacionada: `!inner` descarta o fio sem linha que
  // case, no banco, sem trazer ids para o app. A revisão pendura na
  // mensagem, por isso o embed de dois níveis.
  const joins = [
    input.rating ? `${FEEDBACK_TABLE}!inner(rating)` : null,
    input.outcome ? `${USAGE_TABLE}!inner(outcome)` : null,
    input.review
      ? `${MESSAGES_TABLE}!inner(${REVIEWS_TABLE}!inner(verdict))`
      : null,
  ].filter(Boolean);

  let query = ctx.db
    .from(THREADS_TABLE)
    .select(
      [
        'id, account_id, user_id, status, escalated_at, last_message_at, created_at, accounts:account_id (name)',
        ...joins,
      ].join(', ')
    )
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .range(input.offset, input.offset + input.limit);
  if (input.escalated === true) query = query.eq('status', 'escalated');
  else if (input.status) query = query.eq('status', input.status);
  if (input.rating) {
    query = query.eq(
      `${FEEDBACK_TABLE}.rating`,
      input.rating === 'up' ? 1 : -1
    );
  }
  if (input.outcome) {
    query = query.eq(`${USAGE_TABLE}.outcome`, input.outcome);
  }
  if (input.review) {
    query = query.eq(
      `${MESSAGES_TABLE}.${REVIEWS_TABLE}.verdict`,
      input.review
    );
  }

  const { data, error } = await query;
  if (error) {
    return fail(500, 'internal_error', 'Failed to load the conversations');
  }
  const rows = (data ?? []) as unknown as {
    id: string;
    account_id: string;
    user_id: string;
    status: ThreadStatus;
    escalated_at: string | null;
    last_message_at: string | null;
    created_at: string;
    accounts: { name: string } | { name: string }[] | null;
  }[];
  const page = rows.slice(0, input.limit);

  // Nome de quem perguntou: `profiles` (um por usuário). Falha aqui não
  // derruba a lista — o nome é só rótulo.
  const names = new Map<string, string | null>();
  const userIds = [...new Set(page.map((r) => r.user_id))];
  if (userIds.length > 0) {
    const { data: profiles } = await ctx.db
      .from('profiles')
      .select('user_id, full_name')
      .in('user_id', userIds);
    for (const p of (profiles ?? []) as {
      user_id: string;
      full_name: string | null;
    }[]) {
      names.set(p.user_id, p.full_name ?? null);
    }
  }

  return {
    ok: true,
    data: {
      hasMore: rows.length > input.limit,
      threads: page.map((r) => {
        const account = Array.isArray(r.accounts) ? r.accounts[0] : r.accounts;
        return {
          id: r.id,
          account_id: r.account_id,
          account_name: account?.name ?? null,
          user_id: r.user_id,
          user_name: names.get(r.user_id) ?? null,
          status: r.status,
          escalated_at: r.escalated_at,
          last_message_at: r.last_message_at,
          created_at: r.created_at,
        };
      }),
    },
  };
}

export interface ThreadMessage {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  /** Texto puro. Quem exibe NÃO pode tratá-lo como HTML. */
  content: string;
  sources: unknown[];
  tool_calls: unknown[];
  created_at: string;
  /** A nota do dono da conversa (comentário já mascarado). */
  feedback: MessageFeedback | null;
  /** A marca do proprietário (sem quem marcou: é o e-mail dele). */
  review: MessageReview | null;
}

/** `message_id` → voto e marca das respostas de uma conversa. */
async function loadMarks(
  ctx: AssistantAdminCtx,
  threadId: string,
  messageIds: string[]
): Promise<{
  feedback: Map<string, MessageFeedback>;
  reviews: Map<string, MessageReview>;
} | null> {
  const feedback = new Map<string, MessageFeedback>();
  const reviews = new Map<string, MessageReview>();
  if (messageIds.length === 0) return { feedback, reviews };
  const [votes, marks] = await Promise.all([
    ctx.db
      .from(FEEDBACK_TABLE)
      .select('message_id, rating, reason, comment')
      .eq('thread_id', threadId),
    ctx.db
      .from(REVIEWS_TABLE)
      .select('message_id, verdict, ideal_answer')
      .in('message_id', messageIds),
  ]);
  if (votes.error || marks.error) return null;
  for (const v of (Array.isArray(votes.data) ? votes.data : []) as {
    message_id: string;
    rating: unknown;
    reason: unknown;
    comment: string | null;
  }[]) {
    const rating = toFeedbackRating(v.rating);
    if (!rating) continue;
    feedback.set(v.message_id, {
      rating,
      reason: toFeedbackReason(v.reason),
      comment: v.comment ?? null,
    });
  }
  for (const m of (Array.isArray(marks.data) ? marks.data : []) as {
    message_id: string;
    verdict: ReviewVerdict;
    ideal_answer: string | null;
  }[]) {
    reviews.set(m.message_id, {
      verdict: m.verdict,
      ideal_answer: m.ideal_answer ?? null,
    });
  }
  return { feedback, reviews };
}

export async function getAssistantThread(
  ctx: AssistantAdminCtx,
  input: { id: string }
): Promise<
  ConsoleResult<{ thread: ThreadListItem; messages: ThreadMessage[] }>
> {
  if (!isUuid(input.id))
    return fail(404, 'not_found', 'Conversation not found');
  const { data, error } = await ctx.db
    .from(THREADS_TABLE)
    .select(
      'id, account_id, user_id, status, escalated_at, last_message_at, created_at, accounts:account_id (name)'
    )
    .eq('id', input.id)
    .maybeSingle();
  if (error) {
    return fail(500, 'internal_error', 'Failed to load the conversation');
  }
  if (!data) return fail(404, 'not_found', 'Conversation not found');
  const row = data as unknown as {
    id: string;
    account_id: string;
    user_id: string;
    status: ThreadStatus;
    escalated_at: string | null;
    last_message_at: string | null;
    created_at: string;
    accounts: { name: string } | { name: string }[] | null;
  };
  const account = Array.isArray(row.accounts) ? row.accounts[0] : row.accounts;

  const { data: profile } = await ctx.db
    .from('profiles')
    .select('full_name')
    .eq('user_id', row.user_id)
    .maybeSingle();

  const { data: messages, error: msgErr } = await ctx.db
    .from(MESSAGES_TABLE)
    .select('id, role, content, sources, tool_calls, created_at')
    .eq('thread_id', input.id)
    .order('created_at', { ascending: true })
    // Pergunta e resposta têm o mesmo `created_at`: `user` antes de
    // `assistant` (ver `listMessages` em `thread-store.ts`).
    .order('role', { ascending: false })
    .limit(THREAD_MESSAGES_LIMIT);
  if (msgErr) {
    return fail(500, 'internal_error', 'Failed to load the messages');
  }

  const rows = (messages ?? []) as unknown as ThreadMessage[];
  const marks = await loadMarks(
    ctx,
    input.id,
    rows.filter((m) => m.role === 'assistant').map((m) => m.id)
  );
  if (!marks) return fail(500, 'internal_error', 'Failed to load the messages');

  return {
    ok: true,
    data: {
      thread: {
        id: row.id,
        account_id: row.account_id,
        account_name: account?.name ?? null,
        user_id: row.user_id,
        user_name:
          (profile as { full_name: string | null } | null)?.full_name ?? null,
        status: row.status,
        escalated_at: row.escalated_at,
        last_message_at: row.last_message_at,
        created_at: row.created_at,
      },
      messages: rows.map((m) => ({
        id: m.id,
        role: m.role,
        content: typeof m.content === 'string' ? m.content : '',
        sources: Array.isArray(m.sources) ? m.sources : [],
        tool_calls: Array.isArray(m.tool_calls) ? m.tool_calls : [],
        created_at: m.created_at,
        feedback: marks.feedback.get(m.id) ?? null,
        review: marks.reviews.get(m.id) ?? null,
      })),
    },
  };
}
