// ============================================================
// Voto 👍/👎 no painel novo (SPEC 093 §5.4, E-14). O componente desenha e o
// hook faz o `PUT`; as regras ficam aqui:
//
//   * clicar no mesmo voto retira, clicar no outro troca;
//   * a tela muda na hora e volta ao último voto CONFIRMADO se o `PUT` falhar;
//   * pedidos da mesma resposta saem em fila, na ordem dos cliques, e só o
//     último decide o que fica na tela.
//
// Puro: sem React, sem rede.
// ============================================================

import {
  toFeedbackReason,
  type FeedbackRating,
  type FeedbackReason,
  type MessageFeedback,
} from '../feedback-types';

/** `null` = sem voto. */
export type Vote = MessageFeedback | null;

/** O `feedback` de uma mensagem como `GET /threads/{id}` o devolve. */
export function parseVote(raw: unknown): Vote {
  if (!raw || typeof raw !== 'object') return null;
  const { rating, reason, comment } = raw as Record<string, unknown>;
  if (rating !== 'up' && rating !== 'down') return null;
  return {
    rating,
    reason: toFeedbackReason(reason),
    comment: typeof comment === 'string' && comment ? comment : null,
  };
}

/** Um clique em 👍 ou 👎. */
export function toggleVote(current: Vote, clicked: FeedbackRating): Vote {
  return current?.rating === clicked
    ? null
    : { rating: clicked, reason: null, comment: null };
}

/** O 👎 com os detalhes preenchidos. Comentário só de espaços não vai. */
export function downVote(
  reason: FeedbackReason | null,
  comment: string
): MessageFeedback {
  return { rating: 'down', reason, comment: comment.trim() || null };
}

/**
 * `saved`: o servidor gravou. `failed`: não gravou e a tela voltou ao voto
 * anterior. `superseded`: falhou, mas há um clique mais novo na fila, e é
 * dele o resultado.
 */
export type VoteResult = 'saved' | 'failed' | 'superseded';

export interface VoteSender {
  /** `shown` é o voto na tela: o clique se calcula por ele. */
  send(messageId: string, shown: Vote, next: Vote): Promise<VoteResult>;
}

interface Queue {
  confirmed: Vote;
  seq: number;
  tail: Promise<unknown>;
}

export function createVoteSender(deps: {
  /** Rejeita se o voto não foi gravado. */
  put: (messageId: string, vote: Vote) => Promise<void>;
  /** Desenha o voto na tela. Chamado de forma síncrona dentro de `send`. */
  apply: (messageId: string, vote: Vote) => void;
}): VoteSender {
  const queues = new Map<string, Queue>();

  return {
    send(messageId, shown, next) {
      let queue = queues.get(messageId);
      if (!queue) {
        // Sem nada na fila, o que está na tela é o que o servidor tem.
        queue = { confirmed: shown, seq: 0, tail: Promise.resolve() };
        queues.set(messageId, queue);
      }
      const q = queue;
      const seq = ++q.seq;
      deps.apply(messageId, next);

      const result = q.tail.then(async (): Promise<VoteResult> => {
        let ok = true;
        try {
          await deps.put(messageId, next);
          q.confirmed = next;
        } catch {
          ok = false;
        }
        if (seq !== q.seq) return ok ? 'saved' : 'superseded';
        queues.delete(messageId);
        // Na falha, restaura. No sucesso, reafirma: a conversa pode ter sido
        // relida, com o voto antigo, enquanto o `PUT` ia.
        deps.apply(messageId, q.confirmed);
        return ok ? 'saved' : 'failed';
      });
      q.tail = result;
      return result;
    },
  };
}
