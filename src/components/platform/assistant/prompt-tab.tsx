'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { diffLines, normalizePrompt } from '@/lib/ai/prompt-versions';
import { getDateFnsLocale } from '@/lib/i18n/date-fns-locale';
import {
  PLATFORM_PROMPT_MAX_CHARS,
  PLATFORM_PROMPT_NOTE_MAX_CHARS,
} from '@/lib/platform/assistant/admin/shared';
import { cn } from '@/lib/utils';

import {
  assistantFetch,
  useAssistantError,
  type AssistantState,
} from './assistant-api';

interface Version {
  id: string;
  system_prompt: string;
  note: string | null;
  source: 'console' | 'api';
  created_by: string | null;
  created_at: string;
}

/** Aba Prompt (SPEC 091 §5.3): texto vivo, uma versão nova a cada mudança, restaurar. */
export function PromptTab({
  state,
  onSaved,
}: {
  state: AssistantState;
  onSaved: () => void;
}) {
  const t = useTranslations('Platform.assistant.prompt');
  const errorText = useAssistantError();
  const locale = getDateFnsLocale(useLocale());
  const live = state.systemPrompt ?? '';
  const [text, setText] = useState(live);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<Version[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Version | null>(null);
  const [restoring, setRestoring] = useState(false);

  useEffect(() => setText(live), [live]);

  const loadVersions = useCallback(async () => {
    setLoading(true);
    const res = await assistantFetch<{ versions: Version[] }>(
      '/prompt-versions'
    );
    setLoading(false);
    if (res.ok) setVersions(res.data.versions);
    else toast.error(errorText(res.code));
  }, [errorText]);

  useEffect(() => {
    void loadVersions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dirty = normalizePrompt(text) !== normalizePrompt(live);

  async function handleSave() {
    setSaving(true);
    const res = await assistantFetch<{ changed: boolean }>('/prompt', {
      method: 'PUT',
      json: {
        system_prompt: text,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
    });
    setSaving(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    toast.success(res.data.changed ? t('saved') : t('unchanged'));
    setNote('');
    onSaved();
    void loadVersions();
  }

  async function handleRestore() {
    if (!selected) return;
    setRestoring(true);
    const res = await assistantFetch(
      `/prompt-versions/${selected.id}/restore`,
      {
        method: 'POST',
      }
    );
    setRestoring(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    toast.success(t('restored'));
    setSelected(null);
    onSaved();
    void loadVersions();
  }

  const diff = useMemo(
    () =>
      selected ? diffLines(normalizePrompt(live), selected.system_prompt) : [],
    [selected, live]
  );
  const label = (v: Version) =>
    format(parseISO(v.created_at), 'PPp', { locale });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground text-sm">{t('hint')}</p>
          <p
            role="note"
            className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
          >
            {t('publicWarning')}
          </p>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={14}
            maxLength={PLATFORM_PROMPT_MAX_CHARS}
            className="font-mono text-sm"
          />
          <div className="text-muted-foreground flex justify-end text-xs">
            {t('counter', {
              count: text.length,
              max: PLATFORM_PROMPT_MAX_CHARS,
            })}
          </div>
          <div className="space-y-1.5">
            <Label>{t('note')}</Label>
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={PLATFORM_PROMPT_NOTE_MAX_CHARS}
              placeholder={t('notePlaceholder')}
            />
          </div>
          <Button onClick={handleSave} disabled={saving || !dirty}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            {t('save')}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('versionsTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Loader2 className="text-primary size-5 animate-spin" />
          ) : versions.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('noVersions')}</p>
          ) : (
            <ul className="divide-border divide-y">
              {versions.map((v) => (
                <li key={v.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(v)}
                    className="hover:bg-muted/50 flex w-full items-center justify-between gap-3 px-2 py-2 text-left text-sm"
                  >
                    <span className="text-foreground">{label(v)}</span>
                    <span className="text-muted-foreground flex min-w-0 items-center gap-2">
                      <span className="truncate">{v.note ?? ''}</span>
                      <Badge variant="outline">{t(`source.${v.source}`)}</Badge>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {selected ? (
        <Dialog open onOpenChange={(open) => !open && setSelected(null)}>
          <DialogContent className="border-border bg-popover max-h-[85vh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle className="text-popover-foreground">
                {t('versionTitle', { date: label(selected) })}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t('versionCompare')}
              </DialogDescription>
            </DialogHeader>
            <pre className="bg-muted max-h-96 overflow-auto rounded-md p-3 text-xs break-words whitespace-pre-wrap">
              {diff.length === 0 || !diff.some((l) => l.type !== 'same') ? (
                <span className="text-muted-foreground">
                  {t('noDifference')}
                </span>
              ) : (
                diff.map((l, i) => (
                  <span
                    key={i}
                    className={cn(
                      'block',
                      l.type === 'added' && 'bg-emerald-500/15',
                      l.type === 'removed' && 'bg-red-500/15 line-through'
                    )}
                  >
                    {l.type === 'added'
                      ? '+ '
                      : l.type === 'removed'
                        ? '- '
                        : '  '}
                    {l.text}
                  </span>
                ))
              )}
            </pre>
            {dirty ? (
              <p className="text-muted-foreground text-xs">
                {t('dirtyWarning')}
              </p>
            ) : null}
            <DialogFooter>
              <Button variant="ghost" onClick={() => setSelected(null)}>
                {t('close')}
              </Button>
              <Button onClick={handleRestore} disabled={restoring}>
                {restoring ? <Loader2 className="animate-spin" /> : null}
                {t('restore')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
