'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getDateFnsLocale } from '@/lib/i18n/date-fns-locale';

import { assistantFetch, useAssistantError } from './assistant-api';

type StateFilter = 'open' | 'resolved' | 'all';

interface Escalation {
  id: string;
  account_name: string | null;
  thread_id: string | null;
  source: 'user' | 'assistant';
  summary: string;
  state: 'open' | 'resolved';
  created_at: string;
  resolved_at: string | null;
}

const PAGE = 25;
const FILTERS: StateFilter[] = ['open', 'resolved', 'all'];

/**
 * Escaladas do widget (SPEC 091 A-10, S-1): lista com o resumo MASCARADO e
 * o botão "Resolver". Resolver faz a retenção de 90 dias começar a contar;
 * a escalada esquecida também sai pela purga (180 dias aberta, 90 sem
 * conversa). O resumo é texto do usuário e da IA: renderizado como TEXTO.
 */
export function EscalationsCard() {
  const t = useTranslations('Platform.assistant.escalations');
  const errorText = useAssistantError();
  const locale = getDateFnsLocale(useLocale());
  const [filter, setFilter] = useState<StateFilter>('open');
  const [items, setItems] = useState<Escalation[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [resolving, setResolving] = useState<string | null>(null);
  // Só a resposta do pedido mais recente vale (filtro trocado no meio).
  const requestSeq = useRef(0);

  const load = useCallback(
    async (offset: number) => {
      const seq = ++requestSeq.current;
      setLoading(true);
      const qs = new URLSearchParams({
        state: filter,
        limit: String(PAGE),
        offset: String(offset),
      });
      const res = await assistantFetch<{
        escalations: Escalation[];
        hasMore: boolean;
      }>(`/escalations?${qs}`);
      if (seq !== requestSeq.current) return;
      setLoading(false);
      if (!res.ok) {
        toast.error(errorText(res.code));
        return;
      }
      setItems((prev) => {
        if (offset === 0) return res.data.escalations;
        // Paginação por offset: escalada nova entre páginas repetiria item.
        const seen = new Set(prev.map((e) => e.id));
        return [
          ...prev,
          ...res.data.escalations.filter((e) => !seen.has(e.id)),
        ];
      });
      setHasMore(res.data.hasMore);
    },
    [filter, errorText]
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(0);
  }, [load]);

  async function resolve(id: string) {
    setResolving(id);
    const res = await assistantFetch<{
      escalation: Escalation;
      changed: boolean;
    }>(`/escalations/${id}`, { method: 'PATCH', json: { resolved: true } });
    setResolving(null);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    toast.success(res.data.changed ? t('resolvedToast') : t('alreadyResolved'));
    setItems((prev) =>
      filter === 'open'
        ? prev.filter((e) => e.id !== id)
        : prev.map((e) => (e.id === id ? res.data.escalation : e))
    );
  }

  const when = (iso: string) => format(parseISO(iso), 'PPp', { locale });

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">{t('title')}</CardTitle>
        <div className="flex gap-1">
          {FILTERS.map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? 'default' : 'outline'}
              onClick={() => setFilter(f)}
            >
              {t(`filter.${f}`)}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-muted-foreground text-sm">{t('hint')}</p>
        {items.length === 0 && !loading ? (
          <p className="text-muted-foreground text-sm">{t('empty')}</p>
        ) : (
          <ul className="divide-border divide-y">
            {items.map((e) => (
              <li key={e.id} className="space-y-2 px-2 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="text-foreground block truncate font-medium">
                      {e.account_name ?? t('deletedAccount')}
                    </span>
                    <span className="text-muted-foreground block text-xs">
                      {t(`source.${e.source}`)} ·{' '}
                      {t('openedAt', { date: when(e.created_at) })}
                      {e.resolved_at
                        ? ` · ${t('resolvedAt', { date: when(e.resolved_at) })}`
                        : ''}
                      {e.thread_id ? '' : ` · ${t('noThread')}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge
                      variant={e.state === 'open' ? 'destructive' : 'secondary'}
                    >
                      {t(`state.${e.state}`)}
                    </Badge>
                    {e.state === 'open' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={resolving === e.id}
                        onClick={() => void resolve(e.id)}
                      >
                        {resolving === e.id ? (
                          <Loader2 className="animate-spin" />
                        ) : null}
                        {t('resolve')}
                      </Button>
                    ) : null}
                  </span>
                </div>
                {/* Texto puro (resumo mascarado): nó de texto do React, jamais HTML. */}
                <p className="bg-muted/50 text-foreground rounded-md p-2 text-xs break-words whitespace-pre-wrap">
                  {e.summary}
                </p>
              </li>
            ))}
          </ul>
        )}
        {loading ? (
          <Loader2 className="text-primary size-5 animate-spin" />
        ) : null}
        {hasMore && !loading ? (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load(items.length)}
          >
            {t('loadMore')}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
