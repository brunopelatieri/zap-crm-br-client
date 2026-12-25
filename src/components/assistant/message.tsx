'use client';

// ============================================================
// Uma mensagem do painel novo (SPEC 093 §5.4): texto (puro ou Markdown
// restrito), fontes, indicador de fase, erro e a barra de ações.
// ============================================================

import { useEffect, useMemo, useState } from 'react';
import { MessagePrimitive } from '@assistant-ui/react';
import { Check, Copy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { isUuid } from '@/lib/api/uuid';
import type {
  FeedbackRating,
  MessageFeedback,
} from '@/lib/platform/assistant/feedback-types';
import type { AssistantAction } from '@/lib/platform/assistant/screen/actions';
import {
  canRetry,
  phaseKey,
  type ViewMessage,
} from '@/lib/platform/assistant/widget/chat-state';
import type { VoteResult } from '@/lib/platform/assistant/widget/feedback';
import { markdownToPlainText } from '@/lib/platform/assistant/widget/plain-text';
import {
  citationNumbers,
  splitCitations,
  stripCitations,
} from '@/lib/platform/assistant/widget/sources';
import { cn } from '@/lib/utils';

import { ActionButtons } from './actions';
import { VoteActions } from './feedback';
import { AssistantMarkdown } from './markdown';
import { CitationMarker, SourceList } from './sources';

export interface MessageOptions {
  markdown: boolean;
  citations: boolean;
  feedback: boolean;
  actions: boolean;
}

export interface MessageHandlers {
  onRetry: (question: string) => void;
  onReload: () => void;
  onReveal: (messageId: string) => void;
  /** Clique em 👍 ou 👎, pelo adaptador do pacote. */
  onVote: (message: ViewMessage, clicked: FeedbackRating) => void;
  /** Motivo e comentário do 👎. */
  onVoteDetails: (
    message: ViewMessage,
    vote: MessageFeedback
  ) => Promise<VoteResult>;
  /** Clique num botão proposto. */
  onAction: (action: AssistantAction) => void;
}

const NO_NUMBERS: ReadonlySet<number> = new Set();

function CopyButton({ text }: { text: string }) {
  const t = useTranslations('Assistant');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <Button
      type="button"
      size="xs"
      variant="ghost"
      className="text-muted-foreground"
      aria-label={copied ? t('copied') : t('copyAnswer')}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          toast.error(t('copyFailed'));
        }
      }}
    >
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {copied ? t('copied') : t('copy')}
    </Button>
  );
}

function PlainText({
  text,
  messageId,
  numbers,
}: {
  text: string;
  messageId: string;
  numbers: ReadonlySet<number>;
}) {
  return (
    <p className="whitespace-pre-wrap">
      {splitCitations(text, numbers).map((part, i) =>
        part.type === 'text' ? (
          part.text
        ) : (
          <CitationMarker key={i} messageId={messageId} n={part.n} />
        )
      )}
    </p>
  );
}

export function ChatMessageView({
  message,
  options,
  handlers,
}: {
  message: ViewMessage;
  options: MessageOptions;
  handlers: MessageHandlers;
}) {
  const t = useTranslations('Assistant');
  const isUser = message.role === 'user';
  const numbers = useMemo(
    () => (options.citations ? citationNumbers(message.sources) : NO_NUMBERS),
    [options.citations, message.sources]
  );
  const running = message.status === 'running';

  if (message.status === 'failed' && !isUser) {
    const code = message.errorCode ?? 'generic';
    return (
      <MessagePrimitive.Root className="flex flex-col items-start gap-1">
        <div
          role="alert"
          className="border-destructive/40 bg-destructive/10 max-w-[90%] space-y-2 rounded-lg border px-3 py-2 text-sm"
        >
          <p>{t(`errors.${code}`)}</p>
          {canRetry(code) ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-assistant-retry
              onClick={() => handlers.onRetry(message.question ?? '')}
            >
              {t('retry')}
            </Button>
          ) : null}
          {code === 'connection_lost' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handlers.onReload}
            >
              {t('reload')}
            </Button>
          ) : null}
        </div>
      </MessagePrimitive.Root>
    );
  }

  return (
    <MessagePrimitive.Root
      className={cn(
        'flex flex-col gap-1',
        isUser ? 'items-end' : 'items-start'
      )}
    >
      <span className="text-muted-foreground text-[11px]">
        {isUser ? t('you') : t('assistant')}
      </span>
      {message.content ? (
        <div
          className={cn(
            'max-w-[90%] rounded-lg px-3 py-2 text-sm break-words',
            isUser
              ? 'bg-primary text-primary-foreground whitespace-pre-wrap'
              : 'bg-muted text-foreground',
            (message.status === 'sending' || message.status === 'failed') &&
              'opacity-70'
          )}
        >
          {isUser ? (
            message.content
          ) : (
            <MessagePrimitive.Parts>
              {({ part }) =>
                // As partes de fonte são desenhadas no rodapé, por
                // `SourceList`. Fragmento vazio: `null` cairia no padrão.
                part.type !== 'text' ? (
                  <></>
                ) : options.markdown ? (
                  <AssistantMarkdown messageId={message.id} numbers={numbers} />
                ) : (
                  <PlainText
                    text={message.content}
                    messageId={message.id}
                    numbers={numbers}
                  />
                )
              }
            </MessagePrimitive.Parts>
          )}
        </div>
      ) : null}

      {running ? (
        <p className="text-muted-foreground flex items-center gap-2 text-xs">
          <span
            aria-hidden
            className="bg-primary size-1.5 animate-pulse rounded-full"
          />
          {t(`phase.${phaseKey(message.phase, message.tool)}`)}
        </p>
      ) : null}

      {message.status === 'stopped' ? (
        <div className="text-muted-foreground max-w-[90%] space-y-1 text-xs">
          <p>{message.held ? t('stoppedReady') : t('stoppedNote')}</p>
          {message.held ? (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => handlers.onReveal(message.id)}
            >
              {t('showFull')}
            </Button>
          ) : null}
        </div>
      ) : null}

      {!isUser && message.status === 'done' ? (
        <>
          {options.actions && message.actions ? (
            <ActionButtons
              actions={message.actions}
              onAction={handlers.onAction}
            />
          ) : null}
          <SourceList
            messageId={message.id}
            sources={message.sources}
            numbered={options.citations}
          />
          <div className="flex w-full flex-wrap items-center gap-1">
            <CopyButton
              text={
                options.markdown
                  ? markdownToPlainText(
                      stripCitations(message.content, numbers)
                    )
                  : stripCitations(message.content, numbers)
              }
            />
            {options.feedback && isUuid(message.id) ? (
              <VoteActions
                key={message.id}
                vote={message.feedback ?? null}
                onDetails={(vote) => handlers.onVoteDetails(message, vote)}
              />
            ) : null}
          </div>
        </>
      ) : null}
    </MessagePrimitive.Root>
  );
}
