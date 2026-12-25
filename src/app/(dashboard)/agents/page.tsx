'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import {
  Bot,
  Sparkles,
  Settings2,
  BarChart3,
  Wrench,
  SlidersHorizontal,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { AiPlayground } from '@/components/agents/ai-playground';
import { AiTools } from '@/components/agents/ai-tools';
import { AiTuning } from '@/components/agents/ai-tuning';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { AiConfig } from '@/components/settings/ai-config';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';

const TABS = ['playground', 'setup', 'tools', 'tuning', 'usage'] as const;
type Tab = (typeof TABS)[number];
/** Só de admin para cima. */
const ADMIN_TABS: readonly Tab[] = ['tools', 'tuning', 'usage'];

export default function AgentsPage() {
  const t = useTranslations('Agents.page');
  const { accountRole } = useAuth();
  const canViewUsage = accountRole ? canEditSettings(accountRole) : false;
  const router = useRouter();
  const searchParams = useSearchParams();
  // `?tab=` manda (SPEC 093 F5). Sem ele, ou com aba que o papel não vê, vale
  // a aba de chegada, decidida abaixo.
  const [landing, setLanding] = useState<Tab>('playground');
  const asked = TABS.find((name) => name === searchParams.get('tab'));
  const tab =
    asked && (canViewUsage || !ADMIN_TABS.includes(asked)) ? asked : landing;
  const setTab = (next: Tab) =>
    router.replace(`/agents?tab=${next}`, { scroll: false });
  const [decided, setDecided] = useState(false);
  // SPEC 089 D-20: false = the plan does not include `ai_enabled`.
  const [featureInPlan, setFeatureInPlan] = useState(true);

  // Land first-time users on Setup, returning users on the Playground.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/ai/config');
        const data = await res.json().catch(() => ({}));
        if (!cancelled) {
          setFeatureInPlan(data?.feature_in_plan !== false);
          setLanding(data?.configured ? 'playground' : 'setup');
        }
      } catch {
        if (!cancelled) setLanding('setup');
      } finally {
        if (!cancelled) setDecided(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <div className="flex items-center gap-2">
        <Bot className="text-primary h-6 w-6" />
        <h1 className="text-foreground text-2xl font-bold tracking-tight">
          {t('title')}
        </h1>
      </div>
      <p className="text-muted-foreground mt-1 text-sm">{t('description')}</p>

      {decided && !featureInPlan && (
        <p className="border-border bg-muted/40 text-muted-foreground mt-6 rounded-md border px-4 py-3 text-sm">
          {t('notInPlan')}
        </p>
      )}

      {decided && featureInPlan && (
        <Tabs
          value={tab}
          onValueChange={(v) => setTab(v as Tab)}
          className="mt-6"
        >
          <TabsList>
            <TabsTrigger value="playground">
              <Sparkles className="mr-1.5 h-4 w-4" /> {t('tabPlayground')}
            </TabsTrigger>
            <TabsTrigger value="setup">
              <Settings2 className="mr-1.5 h-4 w-4" /> {t('tabSetup')}
            </TabsTrigger>
            {canViewUsage && (
              <TabsTrigger value="tools">
                <Wrench className="mr-1.5 h-4 w-4" /> {t('tabTools')}
              </TabsTrigger>
            )}
            {canViewUsage && (
              <TabsTrigger value="tuning">
                <SlidersHorizontal className="mr-1.5 h-4 w-4" />{' '}
                {t('tabTuning')}
              </TabsTrigger>
            )}
            {canViewUsage && (
              <TabsTrigger value="usage">
                <BarChart3 className="mr-1.5 h-4 w-4" /> {t('tabUsage')}
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="playground" className="mt-4">
            <AiPlayground onGoToSetup={() => setTab('setup')} />
          </TabsContent>

          <TabsContent value="setup" className="mt-4">
            <AiConfig />
          </TabsContent>

          {canViewUsage && (
            <TabsContent value="tools" className="mt-4">
              <AiTools
                onGoToSetup={() => setTab('setup')}
                onGoToPlayground={() => setTab('playground')}
              />
            </TabsContent>
          )}

          {canViewUsage && (
            <TabsContent value="tuning" className="mt-4">
              <AiTuning />
            </TabsContent>
          )}

          {canViewUsage && (
            <TabsContent value="usage" className="mt-4">
              <AiUsageCard />
            </TabsContent>
          )}
        </Tabs>
      )}
    </div>
  );
}
