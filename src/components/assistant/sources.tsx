'use client';

// ============================================================
// Fontes no rodapé da resposta e o marcador `[n]` que aponta para elas
// (SPEC 093 §5.5). O usuário não abre o trecho do guia (E-9).
// ============================================================

import { useTranslations } from 'next-intl';

import {
  citationNumbers,
  type WidgetSource,
} from '@/lib/platform/assistant/widget/sources';

const sourceElementId = (messageId: string, n: number) =>
  `assistant-source-${messageId}-${n}`;

export function CitationMarker({
  messageId,
  n,
}: {
  messageId: string;
  n: number;
}) {
  const t = useTranslations('Assistant');
  return (
    <button
      type="button"
      className="text-primary focus-visible:ring-ring mx-0.5 rounded align-super text-[0.7em] font-semibold hover:underline focus-visible:ring-2 focus-visible:outline-none"
      aria-label={t('citation', { n })}
      aria-describedby={sourceElementId(messageId, n)}
      onClick={() => {
        const target = document.getElementById(sourceElementId(messageId, n));
        target?.scrollIntoView({ block: 'nearest' });
        target?.focus();
      }}
    >
      [{n}]
    </button>
  );
}

/**
 * Formato novo (todas com número): lista numerada com a seção. Formato
 * antigo, ou citações desligadas: os títulos em linha, como hoje.
 */
export function SourceList({
  messageId,
  sources,
  numbered,
}: {
  messageId: string;
  sources: readonly WidgetSource[];
  numbered: boolean;
}) {
  const t = useTranslations('Assistant');
  if (sources.length === 0) return null;

  if (!numbered || citationNumbers(sources).size === 0) {
    const titles = [...new Set(sources.map((s) => s.title))];
    return (
      <p className="text-muted-foreground max-w-[90%] text-[11px]">
        {t('sources')}: {titles.join(' · ')}
      </p>
    );
  }

  return (
    <div className="text-muted-foreground max-w-[90%] text-[11px]">
      <p>{t('sources')}:</p>
      <ul className="space-y-0.5">
        {sources.map((s) => (
          <li
            key={s.n}
            id={sourceElementId(messageId, s.n!)}
            tabIndex={-1}
            className="focus:bg-muted focus:text-foreground rounded px-1 break-words outline-none"
          >
            {s.n}. {s.title}
            {s.section ? ` › ${s.section}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}
