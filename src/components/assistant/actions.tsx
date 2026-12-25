'use client';

// Os botões que o Assistente propõe (SPEC 093 E-12). Nada roda sem o clique.

import { useMemo } from 'react';
import { ArrowRight, MousePointerClick } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';
import type { AssistantAction } from '@/lib/platform/assistant/screen/actions';
import { actionLabels } from '@/lib/platform/assistant/widget/actions';

export function ActionButtons({
  actions,
  onAction,
}: {
  actions: readonly AssistantAction[];
  onAction: (action: AssistantAction) => void;
}) {
  const t = useTranslations('Assistant.actions');
  const labels = useMemo(() => actionLabels(actions), [actions]);
  if (labels.length === 0) return null;
  return (
    <div role="group" aria-label={t('label')} className="flex flex-wrap gap-2">
      {labels.map(({ action, key, n }) => (
        <Button
          key={action.id}
          type="button"
          size="sm"
          variant="outline"
          className="h-auto min-h-8 py-1 text-left whitespace-normal"
          onClick={() => onAction(action)}
        >
          {n === null ? t(key) : t('numbered', { label: t(key), n })}
          {action.name === 'highlight' ? (
            <MousePointerClick aria-hidden />
          ) : (
            <ArrowRight aria-hidden />
          )}
        </Button>
      ))}
    </div>
  );
}
