'use client';

// ============================================================
// Os botões 👍 e 👎 de uma resposta e o motivo do 👎 (SPEC 093 §5.4, E-14).
// O clique no botão passa pelo adaptador de feedback do `assistant-ui`; o que
// se desenha é o voto do estado do widget, que é quem sabe restaurar.
// ============================================================

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { ActionBarPrimitive } from '@assistant-ui/react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  FEEDBACK_COMMENT_MAX,
  FEEDBACK_REASONS,
  type FeedbackReason,
  type MessageFeedback,
} from '@/lib/platform/assistant/feedback-types';
import {
  downVote,
  type Vote,
  type VoteResult,
} from '@/lib/platform/assistant/widget/feedback';

function VoteDetails({
  vote,
  onSubmit,
  onClose,
  restoreFocus,
}: {
  vote: MessageFeedback;
  onSubmit: (vote: MessageFeedback) => Promise<VoteResult>;
  onClose: () => void;
  /** Para onde o foco volta quando o bloco some de qualquer jeito. */
  restoreFocus: () => void;
}) {
  const t = useTranslations('Assistant');
  const titleId = useId();
  const commentId = useId();
  const countId = useId();
  const rootRef = useRef<HTMLFormElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const sendingRef = useRef(false);
  const mountedRef = useRef(false);
  const [reason, setReason] = useState<FeedbackReason | null>(vote.reason);
  const [comment, setComment] = useState(vote.comment ?? '');
  const [sending, setSending] = useState(false);

  // Só na abertura e no fechamento. A limpeza de um efeito de layout roda
  // antes de o nó sair da página: ainda dá para saber se o foco estava aqui.
  const restoreRef = useRef(restoreFocus);
  useLayoutEffect(() => {
    const root = rootRef.current;
    firstRef.current?.focus({ preventScroll: true });
    root?.scrollIntoView({ block: 'nearest' });
    mountedRef.current = true;
    const restore = restoreRef.current;
    return () => {
      mountedRef.current = false;
      if (root?.contains(document.activeElement)) restore();
    };
  }, []);

  const submit = async () => {
    if (sendingRef.current) return;
    const next = downVote(reason, comment);
    if (next.reason === vote.reason && next.comment === vote.comment) {
      onClose();
      return;
    }
    sendingRef.current = true;
    setSending(true);
    const result = await onSubmit(next);
    // O bloco já saiu (fechado, ou o voto foi retirado): o resultado não é
    // mais dele, e fechar agora fecharia o bloco que veio depois.
    if (!mountedRef.current) return;
    sendingRef.current = false;
    setSending(false);
    // Falhou: o bloco fica, com o que a pessoa escreveu.
    if (result !== 'saved') return;
    toast.success(t('feedback.thanks'));
    onClose();
  };

  return (
    <form
      ref={rootRef}
      aria-labelledby={titleId}
      className="border-border bg-background text-foreground mt-1 w-full max-w-[90%] basis-full space-y-2 rounded-lg border p-3 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // Fecha só este bloco, não o painel.
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <p id={titleId} className="font-medium">
        {t('feedback.detailsTitle')}
      </p>
      <div
        role="group"
        aria-labelledby={titleId}
        className="flex flex-wrap gap-1"
      >
        {FEEDBACK_REASONS.map((key, i) => (
          <Button
            key={key}
            ref={i === 0 ? firstRef : undefined}
            type="button"
            size="xs"
            variant={reason === key ? 'default' : 'outline'}
            aria-pressed={reason === key}
            onClick={() => setReason(reason === key ? null : key)}
          >
            {t(`feedback.reasons.${key}`)}
          </Button>
        ))}
      </div>
      <div className="space-y-1">
        <label htmlFor={commentId}>{t('feedback.comment')}</label>
        <Textarea
          id={commentId}
          value={comment}
          maxLength={FEEDBACK_COMMENT_MAX}
          aria-describedby={countId}
          onChange={(e) => setComment(e.target.value)}
          className="max-h-32"
        />
        <p id={countId} className="text-muted-foreground text-right">
          {t('feedback.commentCount', {
            count: comment.length,
            max: FEEDBACK_COMMENT_MAX,
          })}
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          {t('close')}
        </Button>
        {/* `aria-disabled`, e não `disabled`: o foco não pode cair. */}
        <Button type="submit" size="sm" aria-disabled={sending}>
          {sending ? t('feedback.sending') : t('feedback.send')}
        </Button>
      </div>
    </form>
  );
}

const PRESSED =
  'text-muted-foreground aria-pressed:bg-muted aria-pressed:text-primary';

/**
 * Fica dentro da barra de ações (`flex-wrap`): o bloco do motivo ocupa a
 * linha de baixo.
 */
export function VoteActions({
  vote,
  onDetails,
}: {
  vote: Vote;
  onDetails: (vote: MessageFeedback) => Promise<VoteResult>;
}) {
  const t = useTranslations('Assistant');
  const [asked, setAsked] = useState(false);
  const downRef = useRef<HTMLButtonElement>(null);
  const up = vote?.rating === 'up';
  const down = vote?.rating === 'down';

  return (
    <>
      <ActionBarPrimitive.FeedbackPositive
        render={<Button type="button" size="icon-xs" variant="ghost" />}
        className={PRESSED}
        aria-pressed={up}
        aria-label={t('feedback.up')}
        title={t('feedback.up')}
        onClick={() => setAsked(false)}
      >
        <ThumbsUp aria-hidden className={up ? 'fill-current' : undefined} />
      </ActionBarPrimitive.FeedbackPositive>
      <ActionBarPrimitive.FeedbackNegative
        ref={downRef}
        render={<Button type="button" size="icon-xs" variant="ghost" />}
        className={PRESSED}
        aria-pressed={down}
        aria-label={t('feedback.down')}
        title={t('feedback.down')}
        // Marcar abre o motivo; retirar o fecha.
        onClick={() => setAsked(!down)}
      >
        <ThumbsDown aria-hidden className={down ? 'fill-current' : undefined} />
      </ActionBarPrimitive.FeedbackNegative>
      {asked && vote?.rating === 'down' ? (
        <VoteDetails
          vote={vote}
          onSubmit={onDetails}
          onClose={() => setAsked(false)}
          restoreFocus={() => downRef.current?.focus()}
        />
      ) : null}
    </>
  );
}
