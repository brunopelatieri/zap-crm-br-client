'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { assistantFetch, useAssistantError } from './assistant-api';

interface Totals {
  turns: number;
  tokens: number;
  cost_usd: number;
  cost_known_turns: number;
}
interface Report {
  from_day: string;
  to_day: string;
  by_day: (Totals & { day: string })[];
  by_account: (Totals & {
    account_id: string | null;
    account_name: string | null;
  })[];
  month: Totals & { month: string };
  today: {
    day: string;
    tokens: number;
    budget: number;
    percent_of_budget: number;
  };
  truncated: boolean;
}

const DAY_OPTIONS = ['7', '30', '90'];

/** Aba Uso (SPEC 091 A-6): tokens e custo por conta e por dia, mês e % do orçamento diário. */
export function UsageTab() {
  const t = useTranslations('Platform.assistant.usage');
  const errorText = useAssistantError();
  const locale = useLocale();
  const [days, setDays] = useState('30');
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await assistantFetch<Report>(`/usage?days=${days}`);
    setLoading(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    setReport(res.data);
  }, [days, errorText]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const num = (n: number) => new Intl.NumberFormat(locale).format(n);
  const usd = (n: number) =>
    new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    }).format(n);
  /** Custo parcial: linhas sem custo informado não viram "zero" escondido. */
  const cost = (x: Totals) =>
    x.cost_known_turns === 0
      ? '—'
      : x.cost_known_turns < x.turns
        ? `${usd(x.cost_usd)}*`
        : usd(x.cost_usd);

  if (loading && !report) {
    return <Loader2 className="text-primary size-6 animate-spin" />;
  }
  if (!report) return null;

  const pct = Math.min(100, report.today.percent_of_budget);
  const partialCost = report.by_day.some(
    (d) => d.cost_known_turns > 0 && d.cost_known_turns < d.turns
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('todayTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-foreground text-2xl font-semibold">
              {report.today.percent_of_budget.toLocaleString(locale)}%
            </p>
            <div className="bg-muted h-2 overflow-hidden rounded-full">
              <div
                className="bg-primary h-full"
                style={{ width: `${pct}%` }}
                role="progressbar"
                aria-valuenow={pct}
                aria-valuemin={0}
                aria-valuemax={100}
              />
            </div>
            <p className="text-muted-foreground text-xs">
              {t('todayDetail', {
                tokens: num(report.today.tokens),
                budget: num(report.today.budget),
              })}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t('monthTitle', { month: report.month.month })}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-foreground text-2xl font-semibold">
              {cost(report.month)}
            </p>
            <p className="text-muted-foreground text-xs">
              {t('monthDetail', {
                turns: num(report.month.turns),
                tokens: num(report.month.tokens),
              })}
            </p>
          </CardContent>
        </Card>
      </div>

      {report.truncated ? (
        <p className="text-destructive text-sm">{t('truncated')}</p>
      ) : null}

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">{t('byAccountTitle')}</CardTitle>
          <Select value={days} onValueChange={(v) => v && setDays(v)}>
            <SelectTrigger className="border-border bg-muted text-foreground w-40">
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
        </CardHeader>
        <CardContent>
          {report.by_account.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('empty')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground text-left text-xs">
                  <th className="py-1 font-normal">{t('colAccount')}</th>
                  <th className="py-1 text-right font-normal">
                    {t('colTurns')}
                  </th>
                  <th className="py-1 text-right font-normal">
                    {t('colTokens')}
                  </th>
                  <th className="py-1 text-right font-normal">
                    {t('colCost')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.by_account.map((a) => (
                  <tr
                    key={a.account_id ?? 'deleted'}
                    className="border-border border-t"
                  >
                    <td className="py-1.5">
                      {a.account_name ?? t('deletedAccount')}
                    </td>
                    <td className="py-1.5 text-right">{num(a.turns)}</td>
                    <td className="py-1.5 text-right">{num(a.tokens)}</td>
                    <td className="py-1.5 text-right">{cost(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('byDayTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {report.by_day.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('empty')}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground text-left text-xs">
                  <th className="py-1 font-normal">{t('colDay')}</th>
                  <th className="py-1 text-right font-normal">
                    {t('colTurns')}
                  </th>
                  <th className="py-1 text-right font-normal">
                    {t('colTokens')}
                  </th>
                  <th className="py-1 text-right font-normal">
                    {t('colCost')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {report.by_day.map((d) => (
                  <tr key={d.day} className="border-border border-t">
                    <td className="py-1.5">{d.day}</td>
                    <td className="py-1.5 text-right">{num(d.turns)}</td>
                    <td className="py-1.5 text-right">{num(d.tokens)}</td>
                    <td className="py-1.5 text-right">{cost(d)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {partialCost ? (
            <p className="text-muted-foreground mt-2 text-xs">
              {t('partialCost')}
            </p>
          ) : null}
          <p className="text-muted-foreground mt-2 text-xs">
            {t('timezoneNote')}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
