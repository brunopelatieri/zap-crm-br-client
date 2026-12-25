'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import {
  assistantFetch,
  useAssistantError,
  type AssistantState,
} from './assistant-api';
import type { PlanOption } from './audience-picker';
import { ConfigTab } from './config-tab';
import { KnowledgeTab } from './knowledge-tab';
import { PromptTab } from './prompt-tab';
import { QualityTab } from './quality-tab';
import { EscalationsCard } from './escalations-card';
import { ThreadsTab } from './threads-tab';
import { ToolsTab } from './tools-tab';
import { UsageTab } from './usage-tab';

type Tab =
  'config' | 'prompt' | 'knowledge' | 'tools' | 'threads' | 'quality' | 'usage';
const TABS: Tab[] = [
  'config',
  'prompt',
  'knowledge',
  'tools',
  'threads',
  'quality',
  'usage',
];

/** Console `/admin/assistant` (SPEC 091 §5.3, 093): sete abas sobre o mesmo estado mascarado. */
export function AssistantConsole() {
  const t = useTranslations('Platform.assistant');
  const errorText = useAssistantError();
  const [tab, setTab] = useState<Tab>('config');
  const [state, setState] = useState<AssistantState | null>(null);
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [reindexRecommended, setReindexRecommended] = useState(false);

  const loadState = useCallback(async () => {
    const res = await assistantFetch<{ state: AssistantState }>('');
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    setState(res.data.state);
  }, [errorText]);

  useEffect(() => {
    void loadState();
    (async () => {
      try {
        const res = await fetch('/api/platform/plans', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          plans: { code: string; name: string; is_active: boolean }[];
        };
        setPlans(
          data.plans
            .filter((p) => p.is_active)
            .map((p) => ({ code: p.code, name: p.name }))
        );
      } catch {
        // Sem a lista de planos o público fica em "todos" e o teste sem plano.
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!state) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="text-primary size-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-foreground text-xl font-semibold tracking-tight">
            {t('title')}
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {t('description')}
          </p>
        </div>
        <Badge variant={state.active ? 'secondary' : 'outline'}>
          {state.active
            ? t('status.on')
            : state.configured
              ? t('status.off')
              : t('status.notConfigured')}
        </Badge>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList>
          {TABS.map((key) => (
            <TabsTrigger key={key} value={key}>
              {t(`tabs.${key}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="config" className="pt-2">
          <ConfigTab
            state={state}
            onState={setState}
            reindexRecommended={reindexRecommended}
            onReindexRecommended={() => setReindexRecommended(true)}
            onReindexDone={() => setReindexRecommended(false)}
          />
        </TabsContent>
        <TabsContent value="prompt" className="pt-2">
          <PromptTab state={state} onSaved={() => void loadState()} />
        </TabsContent>
        <TabsContent value="knowledge" className="pt-2">
          <KnowledgeTab plans={plans} />
        </TabsContent>
        <TabsContent value="tools" className="pt-2">
          <ToolsTab />
        </TabsContent>
        <TabsContent value="threads" className="space-y-4 pt-2">
          <EscalationsCard />
          <ThreadsTab />
        </TabsContent>
        <TabsContent value="quality" className="pt-2">
          <QualityTab />
        </TabsContent>
        <TabsContent value="usage" className="pt-2">
          <UsageTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
