'use client';

import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { AssistantPanel } from './assistant-panel';
import { useAssistantContext } from './assistant-provider';

/**
 * Botão do assistente no header (SPEC 091 F3). Só existe quando
 * `GET /api/assistant/availability` disse que sim (A-18): fechado por
 * padrão, nada aparece enquanto carrega.
 */
export function AssistantButton() {
  const t = useTranslations('Assistant');
  const { availability } = useAssistantContext();
  const [open, setOpen] = useState(false);

  if (!availability?.available) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('open')}
        title={t('open')}
        className="text-muted-foreground hover:bg-muted hover:text-foreground flex h-10 w-10 items-center justify-center rounded-md transition-colors"
      >
        <Sparkles className="h-5 w-5" />
      </button>
      <AssistantPanel open={open} onOpenChange={setOpen} />
    </>
  );
}
