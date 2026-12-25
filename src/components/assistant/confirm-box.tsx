'use client';

import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui/button';

/** A confirmação em linha do painel novo (apagar, falar com o suporte). */
export function ConfirmBox({
  text,
  destructive,
  busy,
  onCancel,
  onConfirm,
}: {
  text: string;
  destructive: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const t = useTranslations('Assistant');
  return (
    <div role="group" className="bg-muted/60 space-y-2 rounded-md p-3 text-sm">
      <p>{text}</p>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={busy}
          // O que não se desfaz não nasce com o foco: um Enter a mais apagaria.
          autoFocus={destructive}
          onClick={onCancel}
        >
          {t('cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={destructive ? 'destructive' : 'default'}
          disabled={busy}
          autoFocus={!destructive}
          onClick={onConfirm}
        >
          {t('confirm')}
        </Button>
      </div>
    </div>
  );
}
