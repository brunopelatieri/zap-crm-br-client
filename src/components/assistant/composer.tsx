'use client';

// ============================================================
// Compositor do painel novo (SPEC 093 §5.4): o rascunho é da primitiva do
// `assistant-ui`. O campo nunca é desabilitado, para o foco não se perder
// depois do envio; só o envio é bloqueado.
// ============================================================

import { useRef } from 'react';
import { ComposerPrimitive } from '@assistant-ui/react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

/** Mesmo teto da rota (`ASSISTANT_MESSAGE_MAX`). */
const MESSAGE_MAX = 2000;

export function AssistantComposer({
  isRunning,
  remaining,
  limit,
}: {
  isRunning: boolean;
  remaining: number | undefined;
  limit: number | undefined;
}) {
  const t = useTranslations('Assistant');
  const inputRef = useRef<HTMLTextAreaElement>(null);

  return (
    <ComposerPrimitive.Root
      className="space-y-2"
      // Enviado pelo botão, o foco voltaria ao corpo da página.
      onSubmit={() => inputRef.current?.focus()}
    >
      <ComposerPrimitive.Input
        ref={inputRef}
        render={<Textarea className="max-h-40" />}
        rows={3}
        maxLength={MESSAGE_MAX}
        placeholder={t('placeholder')}
        aria-label={t('placeholder')}
        // Esc fecha o painel; parar é o botão.
        cancelOnEscape={false}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground text-xs">
          {typeof remaining === 'number' && typeof limit === 'number'
            ? t('remaining', { remaining, limit })
            : null}
        </span>
        {isRunning ? (
          <ComposerPrimitive.Cancel
            render={<Button type="button" size="sm" variant="outline" />}
            onClick={() => inputRef.current?.focus()}
          >
            {t('stop')}
          </ComposerPrimitive.Cancel>
        ) : (
          <ComposerPrimitive.Send render={<Button type="submit" size="sm" />}>
            {t('send')}
          </ComposerPrimitive.Send>
        )}
      </div>
    </ComposerPrimitive.Root>
  );
}
