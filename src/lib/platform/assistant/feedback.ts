// ============================================================
// Nota 👍/👎 de uma resposta do assistente (SPEC 093 E-14, §5.3).
//
// Só o dono do fio vota, e só em resposta do assistente. Quem confere é a
// RPC `set_platform_assistant_feedback` (migração 128), numa transação, que
// também espelha a nota na linha de uso. A tabela não tem policy: toda
// leitura daqui filtra pelo dono, vindo da SESSÃO.
//
// O comentário é texto livre do usuário: é mascarado ANTES de gravar, como
// tudo o que o assistente guarda (A-11). A nota sai junto com a conversa
// (cascata).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { stripControl } from '@/lib/ai/tools/input';
import { isUuid } from '@/lib/api/uuid';

import { maskAssistantLimited, type AssistantMaskOptions } from './mask';
import type { ThreadOwner } from './thread-store';

export const FEEDBACK_TABLE = 'platform_assistant_feedback';
export const SET_FEEDBACK_RPC = 'set_platform_assistant_feedback';

/** Espelho do CHECK `reason` da 128. */
export const FEEDBACK_REASONS = [
  'wrong',
  'incomplete',
  'not_understood',
  'outdated',
  'other',
] as const;
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number];

export type FeedbackRating = 'up' | 'down';

export const FEEDBACK_COMMENT_MAX = 500;

/** Por usuário: folga para quem muda de ideia, freio para um laço. */
export const FEEDBACK_RATE_LIMIT = { limit: 30, windowMs: 60_000 };

export interface MessageFeedback {
  rating: FeedbackRating;
  reason: FeedbackReason | null;
  comment: string | null;
}

export interface FeedbackInput {
  /** null = retirar a nota. */
  rating: FeedbackRating | null;
  reason: FeedbackReason | null;
  comment: string | null;
}

/** 1 → 'up', -1 → 'down'; qualquer outra coisa → null. */
export function toFeedbackRating(raw: unknown): FeedbackRating | null {
  return raw === 1 ? 'up' : raw === -1 ? 'down' : null;
}

export function toFeedbackReason(raw: unknown): FeedbackReason | null {
  return FEEDBACK_REASONS.find((r) => r === raw) ?? null;
}

/**
 * Corpo do `PUT …/feedback`: `{ rating: 'up' | 'down' | null, reason?,
 * comment? }`. `reason` e `comment` só acompanham `down`. A mensagem de erro
 * vai na resposta da API (inglês).
 */
export function parseFeedbackBody(
  body: unknown
): { ok: true; value: FeedbackInput } | { ok: false; error: string } {
  const bad = (error: string) => ({ ok: false as const, error });
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return bad('Invalid JSON body');
  }
  const { rating, reason, comment } = body as Record<string, unknown>;
  if (rating !== null && rating !== 'up' && rating !== 'down') {
    return bad("'rating' must be 'up', 'down' or null");
  }
  const hasReason = reason !== undefined && reason !== null;
  const hasComment = comment !== undefined && comment !== null;
  if (rating !== 'down' && (hasReason || hasComment)) {
    return bad("'reason' and 'comment' are only accepted with rating 'down'");
  }
  if (hasReason && !toFeedbackReason(reason)) {
    return bad(`'reason' must be one of: ${FEEDBACK_REASONS.join(', ')}`);
  }
  if (hasComment && typeof comment !== 'string') {
    return bad("'comment' must be a string");
  }
  if (hasComment && (comment as string).length > FEEDBACK_COMMENT_MAX) {
    return bad(`'comment' must be at most ${FEEDBACK_COMMENT_MAX} characters`);
  }
  return {
    ok: true,
    value: {
      rating,
      reason: toFeedbackReason(reason),
      // NUL e afins saem antes: o Postgres recusa o byte e a nota daria 500.
      comment: hasComment
        ? stripControl(comment as string).trim() || null
        : null,
    },
  };
}

export type SetFeedbackResult =
  | { outcome: 'ok'; rating: FeedbackRating | null }
  | { outcome: 'not_found' | 'error' };

/**
 * Grava, troca ou retira a nota. Mensagem inexistente, do usuário, de outra
 * conta ou de outro dono: `not_found`, sem dizer qual. Nunca lança.
 */
export async function setFeedback(
  db: Pick<SupabaseClient, 'rpc'>,
  owner: ThreadOwner,
  messageId: string,
  input: FeedbackInput,
  maskOpts: AssistantMaskOptions = {}
): Promise<SetFeedbackResult> {
  if (!isUuid(messageId)) return { outcome: 'not_found' };
  // A máscara pode alongar o texto; o corte não pode deixar meio par de
  // substituição, que o banco recusa.
  const comment = input.comment
    ? maskAssistantLimited(
        input.comment,
        FEEDBACK_COMMENT_MAX,
        maskOpts
      ).replace(/\p{Cs}$/u, '') || null
    : null;
  try {
    const { data, error } = await db.rpc(SET_FEEDBACK_RPC, {
      p_account_id: owner.accountId,
      p_user_id: owner.userId,
      p_message_id: messageId,
      p_rating: input.rating === null ? null : input.rating === 'up' ? 1 : -1,
      p_reason: input.rating === 'down' ? input.reason : null,
      p_comment: input.rating === 'down' ? comment : null,
    });
    if (error) {
      console.error(
        '[platform assistant] feedback failed:',
        (error as { code?: string }).code ?? 'unknown'
      );
      return { outcome: 'error' };
    }
    const row = (Array.isArray(data) ? data[0] : data) as {
      outcome?: unknown;
      rating?: unknown;
    } | null;
    if (row?.outcome === 'ok') {
      return { outcome: 'ok', rating: toFeedbackRating(row.rating) };
    }
    return {
      outcome: row?.outcome === 'message_not_found' ? 'not_found' : 'error',
    };
  } catch (err) {
    console.error(
      '[platform assistant] feedback threw:',
      err instanceof Error ? err.message : 'unknown'
    );
    return { outcome: 'error' };
  }
}

interface FeedbackRow {
  message_id: string;
  rating: unknown;
  reason: unknown;
  comment: unknown;
}

/** Notas do dono neste fio, por id de mensagem. */
export async function loadThreadFeedback(
  db: Pick<SupabaseClient, 'from'>,
  owner: ThreadOwner,
  threadId: string
): Promise<Map<string, MessageFeedback>> {
  const { data, error } = await db
    .from(FEEDBACK_TABLE)
    .select('message_id, rating, reason, comment')
    .eq('thread_id', threadId)
    .eq('account_id', owner.accountId)
    .eq('user_id', owner.userId);
  if (error) throw error;
  const out = new Map<string, MessageFeedback>();
  for (const row of (data ?? []) as FeedbackRow[]) {
    const rating = toFeedbackRating(row.rating);
    if (!rating) continue;
    out.set(row.message_id, {
      rating,
      reason: toFeedbackReason(row.reason),
      comment: typeof row.comment === 'string' ? row.comment : null,
    });
  }
  return out;
}
