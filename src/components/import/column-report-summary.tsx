'use client';

/**
 * Quais colunas da planilha serão importadas e quais vão ficar de fora,
 * antes de o usuário confirmar. Compartilhado entre o disparo e a
 * importação de contatos — o texto é o mesmo porque o parser é o mesmo.
 */

import { AlertTriangle, Columns3 } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { CONTACT_COLUMNS } from '@/lib/contacts/parse-contact-csv';
import type { ColumnReport } from '@/lib/spreadsheet/parse-csv';

const NAME_ALIASES = CONTACT_COLUMNS.find((c) => c.key === 'name')!.aliases;

export function ColumnReportSummary({ columns }: { columns: ColumnReport }) {
  const t = useTranslations('Import.columns');
  const hasName = columns.recognized.some((c) => c.key === 'name');

  return (
    <div className="border-border bg-card/50 space-y-3 rounded-xl border p-4 text-xs">
      <div className="flex items-center gap-2">
        <Columns3 className="text-primary h-4 w-4 shrink-0" />
        <p className="text-foreground text-sm font-medium">{t('title')}</p>
      </div>

      <div className="space-y-1.5">
        <p className="text-muted-foreground">{t('recognized')}</p>
        <ul className="flex flex-wrap gap-2">
          {columns.recognized.map((column) => (
            <li
              key={column.key}
              className="bg-primary/10 text-primary rounded-md px-2 py-1"
            >
              <code className="font-mono">{column.header}</code>
              {' → '}
              {t(`field.${column.key}`)}
            </li>
          ))}
        </ul>
      </div>

      {columns.ignored.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-amber-500">{t('ignored')}</p>
          <ul className="flex max-h-24 flex-wrap gap-2 overflow-y-auto">
            {columns.ignored.map((column) => (
              <li
                key={column.position}
                className="rounded-md bg-amber-500/10 px-2 py-1 font-mono text-amber-500"
              >
                {column.header || t('untitled', { position: column.position })}
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground">{t('ignoredHint')}</p>
        </div>
      )}

      {!hasName && (
        <p
          role="alert"
          className="flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-amber-500"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t('noName', { aliases: NAME_ALIASES.join(', ') })}
        </p>
      )}
    </div>
  );
}
