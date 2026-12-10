'use client';

import { useCallback, useEffect, useState } from 'react';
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
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { getDateFnsLocale } from '@/lib/i18n/date-fns-locale';
import { cn } from '@/lib/utils';

import { assistantFetch, useAssistantError } from './assistant-api';

type Status = 'open' | 'escalated' | 'closed';

interface Thread {
  id: string;
  account_name: string | null;
  user_name: string | null;
  status: Status;
  escalated_at: string | null;
  last_message_at: string | null;
  created_at: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  content: string;
  sources: unknown[];
  tool_calls: unknown[];
  created_at: string;
}

const PAGE = 25;

/** Texto curto de um item solto (`sources`/`tool_calls` têm forma livre): só strings, nunca HTML. */
function labelOf(item: unknown, keys: string[]): string | null {
  if (typeof item === 'string') return item.slice(0, 120);
  if (item && typeof item === 'object') {
    for (const key of keys) {
      const v = (item as Record<string, unknown>)[key];
      if (typeof v === 'string' && v) return v.slice(0, 120);
    }
  }
  return null;
}

/**
 * Aba Conversas (SPEC 091 A-11): lista e leitura, SOMENTE leitura. O texto
 * das mensagens é do usuário e da IA: é renderizado como TEXTO (um nó de
 * texto do React, nunca HTML), com quebra de linha preservada por CSS.
 */
export function ThreadsTab() {
  const t = useTranslations('Platform.assistant.threads');
  const errorText = useAssistantError();
  const locale = getDateFnsLocale(useLocale());
  const [onlyEscalated, setOnlyEscalated] = useState(true);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      const qs = new URLSearchParams({
        limit: String(PAGE),
        offset: String(offset),
        ...(onlyEscalated ? { escalated: 'true' } : {}),
      });
      const res = await assistantFetch<{ threads: Thread[]; hasMore: boolean }>(
        `/threads?${qs}`
      );
      setLoading(false);
      if (!res.ok) {
        toast.error(errorText(res.code));
        return;
      }
      setThreads((prev) =>
        offset === 0 ? res.data.threads : [...prev, ...res.data.threads]
      );
      setHasMore(res.data.hasMore);
    },
    [onlyEscalated, errorText]
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(0);
  }, [load]);

  const when = (iso: string | null) =>
    iso ? format(parseISO(iso), 'PPp', { locale }) : '—';

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{t('title')}</CardTitle>
        <div className="flex items-center gap-2">
          <Switch
            id="only-escalated"
            checked={onlyEscalated}
            onCheckedChange={setOnlyEscalated}
          />
          <Label htmlFor="only-escalated" className="font-normal">
            {t('onlyEscalated')}
          </Label>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-muted-foreground text-sm">{t('hint')}</p>
        {threads.length === 0 && !loading ? (
          <p className="text-muted-foreground text-sm">{t('empty')}</p>
        ) : (
          <ul className="divide-border divide-y">
            {threads.map((th) => (
              <li key={th.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(th.id)}
                  className="hover:bg-muted/50 flex w-full flex-wrap items-center justify-between gap-2 px-2 py-3 text-left text-sm"
                >
                  <span className="min-w-0">
                    <span className="text-foreground block truncate font-medium">
                      {th.account_name ?? t('deletedAccount')}
                    </span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {th.user_name ?? t('unknownUser')}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="text-muted-foreground text-xs">
                      {when(th.last_message_at ?? th.created_at)}
                    </span>
                    <Badge
                      variant={
                        th.status === 'escalated' ? 'destructive' : 'secondary'
                      }
                    >
                      {t(`status.${th.status}`)}
                    </Badge>
                  </span>
                </button>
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
            onClick={() => void load(threads.length)}
          >
            {t('loadMore')}
          </Button>
        ) : null}
      </CardContent>
      {openId ? (
        <ThreadDialog id={openId} onClose={() => setOpenId(null)} />
      ) : null}
    </Card>
  );
}

function ThreadDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useTranslations('Platform.assistant.threads');
  const errorText = useAssistantError();
  const locale = getDateFnsLocale(useLocale());
  const [data, setData] = useState<{
    thread: Thread;
    messages: Message[];
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await assistantFetch<{ thread: Thread; messages: Message[] }>(
        `/threads/${id}`
      );
      if (cancelled) return;
      if (!res.ok) {
        toast.error(errorText(res.code));
        onClose();
        return;
      }
      setData(res.data);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="border-border bg-popover max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-popover-foreground">
            {data?.thread.account_name ?? t('deletedAccount')}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {data ? t(`status.${data.thread.status}`) : ''}
          </DialogDescription>
        </DialogHeader>
        {!data ? (
          <Loader2 className="text-primary mx-auto size-6 animate-spin" />
        ) : (
          <div className="space-y-3">
            {data.messages.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('noMessages')}</p>
            ) : null}
            {data.messages.map((m) => {
              const sources = m.sources
                .map((s) => labelOf(s, ['title', 'name']))
                .filter((s): s is string => !!s);
              const calls = m.tool_calls
                .map((c) => labelOf(c, ['name', 'tool']))
                .filter((s): s is string => !!s);
              return (
                <div
                  key={m.id}
                  className={cn(
                    'rounded-lg border p-3 text-sm',
                    m.role === 'user' ? 'bg-muted/50' : 'bg-background'
                  )}
                >
                  <div className="text-muted-foreground mb-1 flex justify-between text-xs">
                    <span>{t(`role.${m.role}`)}</span>
                    <span>
                      {format(parseISO(m.created_at), 'PPp', { locale })}
                    </span>
                  </div>
                  {/* Texto puro: um nó de texto do React, jamais HTML. */}
                  <p className="text-foreground break-words whitespace-pre-wrap">
                    {m.content}
                  </p>
                  {sources.length > 0 ? (
                    <p className="text-muted-foreground mt-2 text-xs">
                      {t('sources', { list: sources.join(' · ') })}
                    </p>
                  ) : null}
                  {calls.length > 0 ? (
                    <p className="text-muted-foreground mt-1 text-xs">
                      {t('toolCalls', { list: calls.join(' · ') })}
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
