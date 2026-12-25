'use client';

import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';

/**
 * Aviso de privacidade (F0 §3.2): informativo, sem caixa de aceite. Os
 * parágrafos do voto e da tela só aparecem com o recurso ligado (SPEC 093
 * F7). Texto pendente de revisão jurídica (PD-3).
 */
export function PrivacyNotice({
  onDismiss,
  feedback = false,
  screen = false,
}: {
  onDismiss: () => void;
  feedback?: boolean;
  screen?: boolean;
}) {
  const t = useTranslations('Assistant');
  return (
    <div
      role="note"
      className="border-border bg-muted/50 text-muted-foreground space-y-2 rounded-md border p-3 text-xs leading-relaxed"
    >
      <p>{t('privacyNotice')}</p>
      {feedback ? <p>{t('privacyNoticeFeedback')}</p> : null}
      {screen ? <p>{t('privacyNoticeScreen')}</p> : null}
      <div className="flex justify-end">
        <Button type="button" size="sm" variant="outline" onClick={onDismiss}>
          {t('privacyDismiss')}
        </Button>
      </div>
    </div>
  );
}
