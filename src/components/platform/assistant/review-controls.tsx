'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { ThumbsDown, ThumbsUp } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  IDEAL_ANSWER_MAX_CHARS,
  type ReviewVerdict,
} from '@/lib/platform/assistant/admin/shared';

import { assistantFetch, useAssistantError } from './assistant-api';

export interface MessageVote {
  rating: 'up' | 'down';
  reason: string | null;
  comment: string | null;
}

export interface MessageReviewState {
  verdict: ReviewVerdict;
  ideal_answer: string | null;
}

/** A nota de quem perguntou. Comentário: texto puro, nunca HTML. */
export function VoteLine({ vote }: { vote: MessageVote }) {
  const t = useTranslations('Platform.assistant.review');
  const tReason = useTranslations('Platform.assistant.quality.voteReasons');
  const Icon = vote.rating === 'up' ? ThumbsUp : ThumbsDown;
  return (
    <div className="text-muted-foreground mt-2 flex items-start gap-1.5 text-xs">
      <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      <p className="min-w-0 break-words whitespace-pre-wrap">
        {t(vote.rating === 'up' ? 'votedUp' : 'votedDown')}
        {vote.reason && tReason.has(vote.reason)
          ? ` · ${tReason(vote.reason)}`
          : ''}
        {vote.comment ? ` · ${vote.comment}` : ''}
      </p>
    </div>
  );
}

/** Marca de revisão de uma resposta (SPEC 093 §5.8). */
export function ReviewControls({
  threadId,
  messageId,
  review,
  onChange,
}: {
  threadId: string;
  messageId: string;
  review: MessageReviewState | null;
  onChange: (review: MessageReviewState | null) => void;
}) {
  const t = useTranslations('Platform.assistant.review');
  const errorText = useAssistantError();
  const [ideal, setIdeal] = useState(review?.ideal_answer ?? '');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const idealId = `ideal-${messageId}`;

  const save = async (verdict: ReviewVerdict | null) => {
    setSaving(true);
    const res = await assistantFetch<{ review: MessageReviewState | null }>(
      `/threads/${threadId}/messages/${messageId}/review`,
      {
        method: 'PUT',
        json: {
          verdict,
          ...(verdict && ideal.trim() ? { ideal_answer: ideal } : {}),
        },
      }
    );
    setSaving(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    if (!verdict) {
      setIdeal('');
      setEditing(false);
    }
    onChange(res.data.review);
    toast.success(t(verdict ? 'saved' : 'removed'));
  };

  const dirty = (review?.ideal_answer ?? '') !== ideal.trim();

  return (
    <div className="border-border mt-2 space-y-2 border-t pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {(['approved', 'rejected'] as const).map((verdict) => (
          <Button
            key={verdict}
            size="sm"
            variant={review?.verdict === verdict ? 'default' : 'outline'}
            aria-pressed={review?.verdict === verdict}
            disabled={saving}
            onClick={() => void save(verdict)}
          >
            {t(verdict)}
          </Button>
        ))}
        {review ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={() => void save(null)}
          >
            {t('clear')}
          </Button>
        ) : null}
        {!editing && !ideal ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            {t('addIdeal')}
          </Button>
        ) : null}
      </div>
      {editing || ideal ? (
        <div className="space-y-1">
          <Label htmlFor={idealId} className="text-xs font-normal">
            {t('idealAnswer')}
          </Label>
          <Textarea
            id={idealId}
            value={ideal}
            maxLength={IDEAL_ANSWER_MAX_CHARS}
            onChange={(e) => setIdeal(e.target.value)}
            className="min-h-20 text-sm"
          />
          <p className="text-muted-foreground text-xs">
            {review ? t('idealHint') : t('idealNeedsVerdict')}
          </p>
          {review && dirty ? (
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => void save(review.verdict)}
            >
              {t('saveIdeal')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
