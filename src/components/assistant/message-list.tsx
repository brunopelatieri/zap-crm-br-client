'use client';

import { useEffect, useRef } from 'react';
import { useTranslations } from 'next-intl';

import type { AssistantMessageView } from '@/hooks/use-assistant';
import { cn } from '@/lib/utils';

export function MessageList({
  messages,
  thinking,
}: {
  messages: AssistantMessageView[];
  thinking: boolean;
}) {
  const t = useTranslations('Assistant');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, thinking]);

  if (messages.length === 0 && !thinking) {
    return <p className="text-muted-foreground px-1 text-sm">{t('empty')}</p>;
  }

  return (
    <div className="space-y-3" aria-live="polite">
      {messages.map((m) => (
        <div
          key={m.id}
          className={cn(
            'flex flex-col gap-1',
            m.role === 'user' ? 'items-end' : 'items-start'
          )}
        >
          <span className="text-muted-foreground text-[11px]">
            {m.role === 'user' ? t('you') : t('assistant')}
          </span>
          <div
            className={cn(
              'max-w-[90%] rounded-lg px-3 py-2 text-sm break-words whitespace-pre-wrap',
              m.role === 'user'
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-foreground',
              m.pending && 'opacity-70'
            )}
          >
            {m.content}
          </div>
          {m.role === 'assistant' && m.sources.length > 0 ? (
            <p className="text-muted-foreground max-w-[90%] text-[11px]">
              {t('sources')}: {m.sources.map((s) => s.title).join(' · ')}
            </p>
          ) : null}
        </div>
      ))}
      {thinking ? (
        <p className="text-muted-foreground text-xs">{t('thinking')}</p>
      ) : null}
      <div ref={endRef} />
    </div>
  );
}
