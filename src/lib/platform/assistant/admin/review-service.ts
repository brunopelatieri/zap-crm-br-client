// ============================================================
// Revisão do proprietário (SPEC 093 §5.8): marca uma resposta como
// "aprovada para exportar" ou "rejeitada" e guarda, se quiser, a resposta
// ideal. A marca vive em `platform_assistant_reviews` (128) e sai com a
// mensagem, por cascata: nada sobrevive à conversa (E-16).
//
// Só o console escreve aqui. A auditoria leva ids e o veredito, nunca texto.
// ============================================================

import { stripControl } from '@/lib/ai/tools/input';
import { isUuid } from '@/lib/api/uuid';
import { writePlatformAudit } from '@/lib/platform/audit';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import { isPlainObject, type AssistantAdminCtx } from './context';
import {
  IDEAL_ANSWER_MAX_CHARS,
  REVIEW_VERDICTS,
  type ReviewVerdict,
} from './shared';
import { MESSAGES_TABLE } from './threads-service';

export const REVIEWS_TABLE = 'platform_assistant_reviews';

export interface ReviewInput {
  /** null = retirar a marca. */
  verdict: ReviewVerdict | null;
  idealAnswer: string | null;
}

export interface MessageReview {
  verdict: ReviewVerdict;
  ideal_answer: string | null;
}

/** Corpo do `PUT …/review`: `{ verdict, ideal_answer? }`. */
export function parseReviewInput(body: unknown): ConsoleResult<ReviewInput> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (key !== 'verdict' && key !== 'ideal_answer') {
      return fail(400, 'bad_request', `'${key}' is not a known field`);
    }
  }
  const { verdict, ideal_answer: ideal } = body;
  if (verdict !== null && !REVIEW_VERDICTS.some((v) => v === verdict)) {
    return fail(
      400,
      'bad_request',
      `'verdict' must be one of: ${REVIEW_VERDICTS.join(', ')}, or null`
    );
  }
  if (ideal !== undefined && ideal !== null && typeof ideal !== 'string') {
    return fail(400, 'bad_request', "'ideal_answer' must be a string");
  }
  const idealAnswer =
    typeof ideal === 'string' ? stripControl(ideal).trim() : '';
  if (idealAnswer && verdict === null) {
    return fail(400, 'bad_request', "'ideal_answer' needs a 'verdict'");
  }
  if (idealAnswer.length > IDEAL_ANSWER_MAX_CHARS) {
    return fail(
      400,
      'bad_request',
      `'ideal_answer' must be at most ${IDEAL_ANSWER_MAX_CHARS} characters`
    );
  }
  return {
    ok: true,
    data: {
      verdict: verdict as ReviewVerdict | null,
      idealAnswer: idealAnswer || null,
    },
  };
}

const NOT_FOUND = () => fail(404, 'not_found', 'Message not found');
const FAILED = () => fail(500, 'internal_error', 'Failed to save the review');

/**
 * Grava, troca ou retira a marca de UMA resposta do assistente daquela
 * conversa. Mensagem de outra conversa, do usuário ou já apagada: 404.
 */
export async function setMessageReview(
  ctx: AssistantAdminCtx,
  args: { threadId: string; messageId: string; input: ReviewInput }
): Promise<ConsoleResult<{ review: MessageReview | null }>> {
  const { threadId, messageId, input } = args;
  if (!isUuid(threadId) || !isUuid(messageId)) return NOT_FOUND();

  const { data: message, error: readErr } = await ctx.db
    .from(MESSAGES_TABLE)
    .select('id')
    .eq('id', messageId)
    .eq('thread_id', threadId)
    .eq('role', 'assistant')
    .maybeSingle();
  if (readErr) return FAILED();
  if (!message) return NOT_FOUND();

  if (input.verdict === null) {
    const { error } = await ctx.db
      .from(REVIEWS_TABLE)
      .delete()
      .eq('message_id', messageId);
    if (error) return FAILED();
  } else {
    const { error } = await ctx.db.from(REVIEWS_TABLE).upsert(
      {
        message_id: messageId,
        verdict: input.verdict,
        ideal_answer: input.idealAnswer,
        reviewed_by: ctx.actor,
      },
      { onConflict: 'message_id' }
    );
    // 23503: a conversa saiu (retenção ou o usuário) entre a leitura e aqui.
    if (error) return error.code === '23503' ? NOT_FOUND() : FAILED();
  }

  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.review',
    payload: { threadId, messageId, verdict: input.verdict },
  });

  return {
    ok: true,
    data: {
      review:
        input.verdict === null
          ? null
          : { verdict: input.verdict, ideal_answer: input.idealAnswer },
    },
  };
}
