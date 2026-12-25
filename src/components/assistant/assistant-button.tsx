'use client';

import { lazy, Suspense, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { AssistantPanel } from './assistant-panel';
import { useAssistantWidget } from './assistant-provider';

// SPEC 093 F2: o painel novo (e o `assistant-ui`) só é baixado com `ui_v2`
// ligado e o painel aberto. Se o pedaço não carregar, vale o painel atual.
const AssistantPanelV2 = lazy(() =>
  import('./assistant-panel-v2').catch(() => ({ default: AssistantPanel }))
);

/**
 * Botão do assistente no header (SPEC 091 F3). Só existe quando
 * `GET /api/assistant/availability` disse que sim (A-18): fechado por
 * padrão, nada aparece enquanto carrega.
 */
export function AssistantButton() {
  const t = useTranslations('Assistant');
  const { availability } = useAssistantWidget();
  const [open, setOpen] = useState(false);
  // O painel novo fica montado depois da primeira abertura: fechar não
  // perde a resposta em andamento.
  const [opened, setOpened] = useState(false);

  if (!availability?.available) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setOpened(true);
        }}
        aria-label={t('open')}
        title={t('open')}
        className="text-muted-foreground hover:bg-muted hover:text-foreground flex h-10 w-10 items-center justify-center rounded-md transition-colors"
      >
        <Sparkles className="h-5 w-5" />
      </button>
      {availability.features?.ui_v2 !== true ? (
        <AssistantPanel open={open} onOpenChange={setOpen} />
      ) : opened ? (
        <Suspense fallback={null}>
          <AssistantPanelV2 open={open} onOpenChange={setOpen} />
        </Suspense>
      ) : null}
    </>
  );
}
