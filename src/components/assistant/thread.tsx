'use client';

// ============================================================
// A área de mensagens do painel novo (SPEC 093 §5.4). A rolagem é da
// primitiva do `assistant-ui`; o anúncio ao leitor de tela é uma região
// separada, que fala quando a resposta TERMINA, não a cada fragmento.
// ============================================================

import { useCallback, type ReactNode } from 'react';
import { ThreadPrimitive } from '@assistant-ui/react';
import { ArrowDown } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';

import {
  ChatMessageView,
  type MessageHandlers,
  type MessageOptions,
} from './message';
import { viewOf } from './runtime';

export function AssistantThread({
  options,
  handlers,
  isEmpty,
  loading,
  announcement,
  children,
}: {
  options: MessageOptions;
  handlers: MessageHandlers;
  isEmpty: boolean;
  loading: boolean;
  /** Fase em andamento ou a resposta que acabou de terminar. */
  announcement: string;
  /** Avisos acima das mensagens (privacidade). */
  children?: ReactNode;
}) {
  const t = useTranslations('Assistant');
  const renderMessage = useCallback(
    ({
      message,
    }: {
      message: { metadata: { custom: Record<string, unknown> } };
    }) => {
      // O runtime pode criar mensagens próprias (otimistas), sem a nossa.
      const view = viewOf(message.metadata.custom);
      return view ? (
        <ChatMessageView message={view} options={options} handlers={handlers} />
      ) : null;
    },
    [options, handlers]
  );

  return (
    <ThreadPrimitive.Root className="relative flex min-h-0 flex-1 flex-col">
      <ThreadPrimitive.Viewport
        role="region"
        aria-label={t('messagesLabel')}
        tabIndex={0}
        className="focus-visible:ring-ring flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 outline-none focus-visible:ring-2 focus-visible:ring-inset"
      >
        {children}
        {loading ? (
          <p className="text-muted-foreground px-1 text-sm">{t('loading')}</p>
        ) : isEmpty ? (
          <p className="text-muted-foreground px-1 text-sm">{t('empty')}</p>
        ) : (
          <ThreadPrimitive.Messages>{renderMessage}</ThreadPrimitive.Messages>
        )}
      </ThreadPrimitive.Viewport>
      <ThreadPrimitive.ScrollToBottom
        render={
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            aria-label={t('scrollToBottom')}
            className="bg-background absolute right-4 bottom-2 rounded-full shadow disabled:hidden"
          />
        }
      >
        <ArrowDown aria-hidden />
      </ThreadPrimitive.ScrollToBottom>
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </ThreadPrimitive.Root>
  );
}
