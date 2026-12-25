'use client';

// ============================================================
// Lista de conversas (SPEC 093 E-10): até 20, abrir, nova e apagar. Sem
// ramificar nem editar. Apagar segue valendo para qualquer conversa do
// próprio usuário (SPEC 091 A-11).
// ============================================================

import { useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import type { AssistantThreadSummary } from '@/hooks/use-assistant';
import { cn } from '@/lib/utils';

import { ConfirmBox } from './confirm-box';

export function AssistantThreadList({
  threads,
  currentId,
  disabled,
  onBack,
  onNew,
  onOpen,
  onDelete,
}: {
  /** `null` enquanto carrega. */
  threads: AssistantThreadSummary[] | null;
  currentId: string | null;
  /** Há resposta a caminho: trocar ou apagar esperam. */
  disabled: boolean;
  onBack: () => void;
  onNew: () => void;
  onOpen: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
}) {
  const t = useTranslations('Assistant');
  const locale = useLocale();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'short',
    timeStyle: 'short',
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-border flex items-center justify-between gap-2 border-b px-4 py-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          autoFocus
          onClick={onBack}
        >
          <ArrowLeft aria-hidden />
          {t('backToChat')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={onNew}
        >
          {t('newThread')}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        <h3 className="mb-2 text-sm font-medium">{t('conversations')}</h3>
        {threads === null ? (
          <p className="text-muted-foreground text-sm">{t('loading')}</p>
        ) : threads.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t('conversationsEmpty')}
          </p>
        ) : (
          <ul className="space-y-1">
            {threads.map((thread) => {
              const title = thread.title ?? t('conversationUntitled');
              const when = thread.lastMessageAt
                ? date.format(new Date(thread.lastMessageAt))
                : null;
              const tags = [
                when,
                thread.id === currentId ? t('conversationCurrent') : null,
                thread.status === 'escalated'
                  ? t('conversationEscalated')
                  : thread.status === 'closed'
                    ? t('conversationClosed')
                    : null,
              ].filter(Boolean);
              return (
                <li key={thread.id} className="space-y-1">
                  <div
                    className={cn(
                      'border-border flex items-center gap-1 rounded-md border pr-1',
                      thread.id === currentId && 'bg-muted'
                    )}
                  >
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={t('conversationOpen', { title })}
                      aria-current={
                        thread.id === currentId ? 'true' : undefined
                      }
                      className="hover:bg-muted focus-visible:ring-ring min-w-0 flex-1 rounded-md px-3 py-2 text-left focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
                      onClick={() => onOpen(thread.id)}
                    >
                      <span className="block truncate text-sm">{title}</span>
                      <span className="text-muted-foreground block text-[11px]">
                        {tags.join(' · ')}
                      </span>
                    </button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      className="text-muted-foreground hover:text-destructive"
                      disabled={disabled || busy}
                      aria-label={t('conversationDelete', { title })}
                      onClick={() => setConfirming(thread.id)}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                  {confirming === thread.id ? (
                    <ConfirmBox
                      text={
                        thread.status === 'escalated'
                          ? t('deleteConfirmEscalated')
                          : t('deleteConfirm')
                      }
                      destructive
                      busy={busy}
                      onCancel={() => setConfirming(null)}
                      onConfirm={async () => {
                        setBusy(true);
                        try {
                          await onDelete(thread.id);
                        } finally {
                          setBusy(false);
                          setConfirming(null);
                        }
                      }}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
