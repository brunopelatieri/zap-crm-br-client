'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Download, Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ExportFormat } from '@/lib/platform/assistant/admin/export-service';

import { ASSISTANT_API, useAssistantError } from './assistant-api';

interface Exported {
  lines: number;
  changed: number;
  skipped: number;
  truncated: boolean;
}

/**
 * Baixa o `.jsonl` das respostas aprovadas (SPEC 093 §5.11). Não usa um link
 * direto: as contagens vêm em cabeçalhos, e o arquivo vazio não é baixado.
 */
export function ExportCard() {
  const t = useTranslations('Platform.assistant.quality.export');
  const errorText = useAssistantError();
  const locale = useLocale();
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const [last, setLast] = useState<Exported | null>(null);

  const num = (n: number) => new Intl.NumberFormat(locale).format(n);

  async function download(format: ExportFormat) {
    setBusy(format);
    setLast(null);
    try {
      const res = await fetch(
        `${ASSISTANT_API}/quality/export?format=${format}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          code?: string;
        } | null;
        toast.error(errorText(body?.code));
        return;
      }
      const count = (name: string) => Number(res.headers.get(name) ?? 0);
      const result: Exported = {
        lines: count('X-Export-Lines'),
        changed: count('X-Export-Lines-Changed'),
        skipped: count('X-Export-Skipped'),
        truncated: res.headers.get('X-Export-Truncated') === 'true',
      };
      if (result.lines > 0) {
        const url = URL.createObjectURL(await res.blob());
        const link = document.createElement('a');
        link.href = url;
        link.download = `assistant-cases-${format}.jsonl`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 0);
      }
      setLast(result);
    } catch {
      toast.error(errorText('network'));
    } finally {
      setBusy(null);
    }
  }

  const button = (format: ExportFormat) => (
    <Button
      variant="outline"
      size="sm"
      disabled={busy !== null}
      onClick={() => void download(format)}
    >
      {busy === format ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <Download className="size-4" />
      )}
      {t(format)}
    </Button>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">{t('hint')}</p>
        <div className="flex flex-wrap gap-2">
          {button('eval')}
          {button('chat')}
        </div>
        {last ? (
          <div role="status" className="text-muted-foreground space-y-1">
            <p>
              {last.lines === 0
                ? t('nothing')
                : t('done', { count: last.lines, total: num(last.lines) })}
            </p>
            {last.changed > 0 ? (
              <p className="text-destructive">
                {t('changed', { count: last.changed })}
              </p>
            ) : null}
            {last.skipped > 0 ? (
              <p>{t('skipped', { count: last.skipped })}</p>
            ) : null}
            {last.truncated ? <p>{t('truncated')}</p> : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
