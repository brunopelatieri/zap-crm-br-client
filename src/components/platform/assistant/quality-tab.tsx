'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { getDateFnsLocale } from '@/lib/i18n/date-fns-locale';
import type { QualityReport } from '@/lib/platform/assistant/admin/quality-service';

import { assistantFetch, useAssistantError } from './assistant-api';
import { ExportCard } from './export-card';
import { ThreadDialog } from './threads-tab';

const DAY_OPTIONS = ['7', '30', '90', '365'];
const ALL = 'all';

/** `YYYY-MM-DD` em America/Sao_Paulo, o fuso dos dias do relatório. */
function saoPauloDay(instant: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** Aba Qualidade (SPEC 093 §5.8): agregados sem texto e atalho para as conversas. */
export function QualityTab() {
  const t = useTranslations('Platform.assistant.quality');
  const errorText = useAssistantError();
  const locale = useLocale();
  const dateLocale = getDateFnsLocale(locale);
  const [days, setDays] = useState('30');
  const [model, setModel] = useState(ALL);
  const [promptVersion, setPromptVersion] = useState(ALL);
  const [report, setReport] = useState<QualityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<{
    threadId: string;
    messageId: string | null;
  } | null>(null);
  const latest = useRef(0);
  // Rótulos já vistos: a versão escolhida pode não estar no período novo.
  const [versionLabels, setVersionLabels] = useState<Record<string, string>>(
    {}
  );

  const load = useCallback(async () => {
    const seq = ++latest.current;
    setLoading(true);
    const now = Date.now();
    const qs = new URLSearchParams({
      from: saoPauloDay(now - (Number(days) - 1) * 86_400_000),
      to: saoPauloDay(now),
      ...(model !== ALL ? { model } : {}),
      ...(promptVersion !== ALL ? { prompt_version: promptVersion } : {}),
    });
    const res = await assistantFetch<QualityReport>(`/quality?${qs}`);
    if (seq !== latest.current) return;
    setLoading(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    setReport(res.data);
    setVersionLabels((prev) => ({
      ...prev,
      ...Object.fromEntries(
        res.data.filters.prompt_versions.map((v) => [v.id, v.label])
      ),
    }));
  }, [days, model, promptVersion, errorText]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const num = (n: number) => new Intl.NumberFormat(locale).format(n);
  const pct = (n: number) =>
    new Intl.NumberFormat(locale, {
      style: 'percent',
      maximumFractionDigits: 1,
    }).format(n);
  const seconds = (ms: number | null) =>
    ms === null
      ? '—'
      : t('seconds', {
          value: new Intl.NumberFormat(locale, {
            maximumFractionDigits: 1,
          }).format(ms / 1000),
        });

  const filters = (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={days} onValueChange={(v) => v && setDays(v)}>
        <SelectTrigger
          aria-label={t('period')}
          className="border-border bg-muted text-foreground w-44"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="border-border bg-popover">
          {DAY_OPTIONS.map((d) => (
            <SelectItem key={d} value={d}>
              {t('lastDays', { count: Number(d) })}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={model} onValueChange={(v) => v && setModel(v)}>
        <SelectTrigger
          aria-label={t('model')}
          className="border-border bg-muted text-foreground w-64"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="border-border bg-popover">
          <SelectItem value={ALL}>{t('allModels')}</SelectItem>
          {[
            ...new Set([
              ...(report?.filters.models ?? []),
              ...(model !== ALL ? [model] : []),
            ]),
          ].map((m) => (
            <SelectItem key={m} value={m}>
              {m}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={promptVersion}
        onValueChange={(v) => v && setPromptVersion(v)}
      >
        <SelectTrigger
          aria-label={t('promptVersion')}
          className="border-border bg-muted text-foreground w-44"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="border-border bg-popover">
          <SelectItem value={ALL}>{t('allVersions')}</SelectItem>
          {[
            ...new Set([
              ...(report?.filters.prompt_versions.map((v) => v.id) ?? []),
              ...(promptVersion !== ALL ? [promptVersion] : []),
            ]),
          ].map((id) => (
            <SelectItem key={id} value={id}>
              {versionLabels[id] ?? '?'}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {loading ? (
        <Loader2 className="text-primary size-5 animate-spin" />
      ) : null}
    </div>
  );

  if (!report) return filters;

  const counts = (
    items: { reason: string; count: number }[],
    group: 'voteReasons' | 'handoffReasons'
  ) =>
    items.length === 0 ? null : (
      <ul className="text-muted-foreground space-y-0.5 text-xs">
        {items.map((r) => (
          <li key={r.reason} className="flex justify-between gap-2">
            <span>
              {t.has(`${group}.${r.reason}`)
                ? t(`${group}.${r.reason}`)
                : r.reason}
            </span>
            <span>{num(r.count)}</span>
          </li>
        ))}
      </ul>
    );

  const { feedback, handoff, retrieval, latency, steps, stream } = report;

  return (
    <div className="space-y-4">
      {filters}
      <p className="text-muted-foreground text-sm">
        {t('summary', { turns: num(report.turns) })}
      </p>
      {report.truncated ? (
        <p className="text-destructive text-sm">{t('truncated')}</p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Metric
          title={t('upTitle')}
          value={pct(feedback.up_rate)}
          detail={t('votesDetail', {
            count: feedback.up,
            total: num(report.answers),
          })}
        />
        <Metric
          title={t('downTitle')}
          value={pct(feedback.down_rate)}
          detail={t('votesDetail', {
            count: feedback.down,
            total: num(report.answers),
          })}
        >
          {counts(feedback.reasons, 'voteReasons')}
        </Metric>
        <Metric
          title={t('handoffTitle')}
          value={pct(handoff.rate)}
          detail={t('handoffDetail', { count: handoff.total })}
        >
          {counts(handoff.by_reason, 'handoffReasons')}
        </Metric>
        <Metric
          title={t('noHitsTitle')}
          value={pct(retrieval.without_hits_rate)}
          detail={t('noHitsDetail', { count: retrieval.without_hits })}
        />
        <Metric
          title={t('latencyTitle')}
          value={seconds(latency.total.p50)}
          detail={t('latencyDetail', { p95: seconds(latency.total.p95) })}
        >
          <p className="text-muted-foreground text-xs">
            {latency.first_text.count > 0
              ? t('firstText', {
                  p50: seconds(latency.first_text.p50),
                  p95: seconds(latency.first_text.p95),
                })
              : t('noStream')}
          </p>
        </Metric>
        <Metric
          title={t('replacedTitle')}
          value={stream.streamed > 0 ? pct(stream.replaced_rate) : '—'}
          detail={t('replacedDetail', {
            replaced: num(stream.replaced),
            streamed: num(stream.streamed),
          })}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('toolsTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-muted-foreground">
            {t('toolsDetail', {
              steps: num(steps.avg_steps ?? 0),
              calls: num(steps.avg_tool_calls ?? 0),
            })}
          </p>
          {steps.tools.length > 0 ? (
            <ul className="space-y-1">
              {steps.tools.map((tool) => (
                <li key={tool.name} className="flex justify-between gap-2">
                  <code className="text-xs">{tool.name}</code>
                  <span className="text-muted-foreground text-xs">
                    {t('toolCounts', {
                      calls: num(tool.calls),
                      errors: num(tool.errors),
                    })}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('topDocsTitle')}</CardTitle>
          </CardHeader>
          <CardContent>
            {retrieval.top_documents.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('empty')}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {retrieval.top_documents.map((d) => (
                  <li key={d.id} className="flex justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {d.title ?? t('deletedDocument')}
                    </span>
                    <span className="text-muted-foreground">
                      {num(d.count)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t('neverTitle', { count: retrieval.never_retrieved_total })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {retrieval.never_retrieved.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('neverEmpty')}</p>
            ) : (
              <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
                {retrieval.never_retrieved.map((d) => (
                  <li key={d.id} className="truncate">
                    {d.title}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('flaggedTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-muted-foreground text-sm">{t('flaggedHint')}</p>
          {report.flagged.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('flaggedEmpty')}</p>
          ) : (
            <ul className="divide-border divide-y">
              {report.flagged.map((f, i) => (
                <li
                  key={f.message_id ?? i}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground text-xs">
                      {format(parseISO(f.created_at), 'PPp', {
                        locale: dateLocale,
                      })}
                    </span>
                    {f.rating === 'down' ? (
                      <Badge variant="destructive">
                        {f.reason && t.has(`voteReasons.${f.reason}`)
                          ? t(`voteReasons.${f.reason}`)
                          : t('downBadge')}
                      </Badge>
                    ) : null}
                    {f.outcome === 'not_covered' ? (
                      <Badge variant="secondary">
                        {f.not_covered_reason &&
                        t.has(`handoffReasons.${f.not_covered_reason}`)
                          ? t(`handoffReasons.${f.not_covered_reason}`)
                          : t('handoffBadge')}
                      </Badge>
                    ) : null}
                  </span>
                  {f.thread_id ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        setOpen({
                          threadId: f.thread_id!,
                          messageId: f.message_id,
                        })
                      }
                    >
                      {t('openThread')}
                    </Button>
                  ) : (
                    <span className="text-muted-foreground text-xs">
                      {t('threadGone')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {report.flagged_total > report.flagged.length ? (
            <p className="text-muted-foreground text-xs">
              {t('flaggedMore', {
                shown: num(report.flagged.length),
                total: num(report.flagged_total),
              })}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <ExportCard />

      {open ? (
        <ThreadDialog
          id={open.threadId}
          focusMessageId={open.messageId}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  );
}

function Metric({
  title,
  value,
  detail,
  children,
}: {
  title: string;
  value: string;
  detail: string;
  children?: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-foreground text-2xl font-semibold">{value}</p>
        <p className="text-muted-foreground text-xs">{detail}</p>
        {children}
      </CardContent>
    </Card>
  );
}
