'use client';

import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';

/** Aviso de privacidade (F0 §3.2): informativo, sem caixa de aceite. */
export function PrivacyNotice({ onDismiss }: { onDismiss: () => void }) {
  const t = useTranslations('Assistant');
  return (
    <div
      role="note"
      className="border-border bg-muted/50 text-muted-foreground space-y-2 rounded-md border p-3 text-xs leading-relaxed"
    >
      <p>{t('privacyNotice')}</p>
      <div className="flex justify-end">
        <Button type="button" size="sm" variant="outline" onClick={onDismiss}>
          {t('privacyDismiss')}
        </Button>
      </div>
    </div>
  );
}
