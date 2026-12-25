'use client';

import { lazy, Suspense } from 'react';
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
 * Botão do assistente (SPEC 091 F3): no header e no editor de automação, que
 * cobre o header. Só existe quando `GET /api/assistant/availability` disse
 * que sim (A-18): fechado por padrão, nada aparece enquanto carrega.
 */
export function AssistantButton() {
  const t = useTranslations('Assistant');
  const { availability, setOpen } = useAssistantWidget();

  if (!availability?.available) return null;

  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label={t('open')}
      title={t('open')}
      className="text-muted-foreground hover:bg-muted hover:text-foreground flex h-10 w-10 shrink-0 items-center justify-center rounded-md transition-colors"
    >
      <Sparkles className="h-5 w-5" />
    </button>
  );
}

/**
 * O painel, um só por sessão (`dashboard-shell.tsx`): a conversa é a mesma em
 * qualquer botão e continua depois de trocar de tela.
 */
export function AssistantPanelHost() {
  const { availability, open, opened, setOpen } = useAssistantWidget();

  if (!availability?.available) return null;
  if (availability.features?.ui_v2 !== true) {
    return <AssistantPanel open={open} onOpenChange={setOpen} />;
  }
  // O painel novo fica montado depois da primeira abertura: fechar não perde
  // a resposta em andamento.
  return opened ? (
    <Suspense fallback={null}>
      <AssistantPanelV2 open={open} onOpenChange={setOpen} />
    </Suspense>
  ) : null;
}
