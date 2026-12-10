'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Search } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

import { assistantFetch, useAssistantError } from './assistant-api';
import type { PlanOption } from './audience-picker';

interface Hit {
  chunk_id: string;
  title: string | null;
  heading: string | null;
  content: string;
  distance: number | null;
  score: number;
  origin: 'semantic' | 'lexical' | 'both';
}

interface SearchResult {
  search_failed: boolean;
  used_embedding: boolean;
  embedding_failed: boolean;
  knowledge_empty: boolean;
  embeddings_key_unreadable: boolean;
  hits: Hit[];
}

const NO_PLAN = '__none__';
const PREVIEW_CHARS = 280;

/**
 * Teste de recuperação (SPEC 091 §5.3): a pergunta e o plano de quem
 * pergunta; mostra os trechos que o assistente receberia, SEM chamar o LLM.
 * O conteúdo é renderizado como texto.
 */
export function RetrievalTest({ plans }: { plans: PlanOption[] }) {
  const t = useTranslations('Platform.assistant.knowledge.test');
  const errorText = useAssistantError();
  const [query, setQuery] = useState('');
  const [plan, setPlan] = useState(NO_PLAN);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);

  async function run() {
    const q = query.trim();
    if (!q || loading) return;
    setLoading(true);
    const res = await assistantFetch<SearchResult>('/knowledge/search', {
      method: 'POST',
      json: { query: q, ...(plan !== NO_PLAN ? { plan_code: plan } : {}) },
    });
    setLoading(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    setResult(res.data);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-muted-foreground text-sm">{t('hint')}</p>
        <Textarea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          rows={2}
          maxLength={2000}
          placeholder={t('placeholder')}
        />
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label>{t('plan')}</Label>
            <Select value={plan} onValueChange={(v) => v && setPlan(v)}>
              <SelectTrigger className="border-border bg-muted text-foreground w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-border bg-popover">
                <SelectItem value={NO_PLAN}>{t('planNone')}</SelectItem>
                {plans.map((p) => (
                  <SelectItem key={p.code} value={p.code}>
                    {p.name} ({p.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button onClick={run} disabled={loading || !query.trim()}>
            {loading ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Search className="size-4" />
            )}
            {t('run')}
          </Button>
        </div>

        {result ? (
          <div className="space-y-2">
            {result.search_failed ? (
              <p className="text-destructive text-sm">{t('searchFailed')}</p>
            ) : result.knowledge_empty ? (
              <p className="text-muted-foreground text-sm">{t('empty')}</p>
            ) : result.hits.length === 0 ? (
              <p className="text-muted-foreground text-sm">{t('noHits')}</p>
            ) : null}
            {result.embeddings_key_unreadable ? (
              <p className="text-destructive text-xs">{t('keyUnreadable')}</p>
            ) : !result.used_embedding ? (
              <p className="text-muted-foreground text-xs">
                {result.embedding_failed
                  ? t('embeddingFailed')
                  : t('lexicalOnly')}
              </p>
            ) : null}
            {result.hits.map((hit, i) => (
              <div
                key={hit.chunk_id}
                className="border-border rounded-md border p-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-foreground font-medium">
                    {i + 1}. {hit.title ?? t('untitled')}
                    {hit.heading ? ` — ${hit.heading}` : ''}
                  </span>
                  <span className="flex items-center gap-2">
                    <Badge variant="outline">{t(`origin.${hit.origin}`)}</Badge>
                    <span className="text-muted-foreground text-xs">
                      {t('score', { score: hit.score.toFixed(4) })}
                      {hit.distance !== null
                        ? ` · ${t('distance', { distance: hit.distance.toFixed(3) })}`
                        : ''}
                    </span>
                  </span>
                </div>
                <p className="text-muted-foreground mt-1 break-words whitespace-pre-wrap">
                  {hit.content.length > PREVIEW_CHARS
                    ? `${hit.content.slice(0, PREVIEW_CHARS)}…`
                    : hit.content}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
