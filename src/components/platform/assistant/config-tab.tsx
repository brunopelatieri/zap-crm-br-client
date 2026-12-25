'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  ASSISTANT_FEATURE_PHASE,
  ASSISTANT_FEATURES,
  IMPLEMENTED_ASSISTANT_FEATURES,
  assistantFeatureEnvName,
  type AssistantFeature,
  type AssistantFeatures,
} from '@/lib/platform/assistant/features';

import {
  assistantFetch,
  useAssistantError,
  type AssistantState,
} from './assistant-api';

type Provider = 'openai' | 'anthropic' | 'openrouter';
const PROVIDERS: Provider[] = ['openrouter', 'openai', 'anthropic'];

/**
 * Aba Configuração (SPEC 091 A-3, A-6, A-18). A chave do provedor é da
 * PLATAFORMA: entra por aqui, é cifrada no servidor e NUNCA volta — a tela só
 * sabe se existe (`hasKey`). O campo da chave é limpo depois de salvar.
 */
export function ConfigTab({
  state,
  onState,
  reindexRecommended,
  onReindexRecommended,
  onReindexDone,
}: {
  state: AssistantState;
  onState: (s: AssistantState) => void;
  reindexRecommended: boolean;
  onReindexRecommended: () => void;
  onReindexDone: () => void;
}) {
  const t = useTranslations('Platform.assistant.config');
  const errorText = useAssistantError();
  const [provider, setProvider] = useState<Provider>(
    state.provider ?? state.defaults.provider
  );
  const [model, setModel] = useState(state.model ?? state.defaults.model);
  const [apiKey, setApiKey] = useState('');
  const [embProvider, setEmbProvider] = useState(state.embeddingsProvider);
  const [embKey, setEmbKey] = useState('');
  const [budget, setBudget] = useState(String(state.dailyTokenBudget));
  const [deny, setDeny] = useState(state.providerOptions.denyDataCollection);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testOk, setTestOk] = useState<boolean | null>(null);
  const [reindexing, setReindexing] = useState(false);
  // Posição otimista das chaves de recurso enquanto o PATCH não volta.
  const [pending, setPending] = useState<Partial<AssistantFeatures>>({});
  const togglingFeature = Object.keys(pending).length > 0;

  async function patch(body: Record<string, unknown>, okMessage: string) {
    setSaving(true);
    const res = await assistantFetch<{
      state: AssistantState;
      reindexRecommended: boolean;
    }>('', { method: 'PATCH', json: body });
    setSaving(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return false;
    }
    onState(res.data.state);
    setApiKey('');
    setEmbKey('');
    toast.success(okMessage);
    if (res.data.reindexRecommended) onReindexRecommended();
    return true;
  }

  // Fora do `patch()`: ligar uma chave não pode limpar o que está digitado
  // nos campos ainda não salvos. Se falhar, `pending` sai e o interruptor volta.
  async function toggleFeature(key: AssistantFeature, on: boolean) {
    setPending({ [key]: on });
    const res = await assistantFetch<{ state: AssistantState }>('', {
      method: 'PATCH',
      json: { features: { [key]: on } },
    });
    setPending({});
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    onState(res.data.state);
    if (!on) toast.success(t('featureOff'));
    else if (IMPLEMENTED_ASSISTANT_FEATURES.includes(key)) {
      toast.success(t('featureOn'));
    } else {
      toast.success(
        t('featureOnPending', { phase: ASSISTANT_FEATURE_PHASE[key] })
      );
    }
  }

  async function handleSave() {
    const body: Record<string, unknown> = {};
    if (provider !== (state.provider ?? state.defaults.provider)) {
      body.provider = provider;
    }
    if (model.trim() !== (state.model ?? state.defaults.model)) {
      body.model = model.trim();
    }
    if (!state.provider && !('provider' in body)) body.provider = provider;
    if (!state.model && !('model' in body)) body.model = model.trim();
    if (apiKey.trim()) body.api_key = apiKey.trim();
    if (embProvider !== state.embeddingsProvider) {
      body.embeddings_provider = embProvider;
    }
    if (embKey.trim()) body.embeddings_api_key = embKey.trim();
    const n = Number(budget);
    if (!Number.isInteger(n) || n <= 0) {
      toast.error(t('budgetInvalid'));
      return;
    }
    if (n !== state.dailyTokenBudget) body.daily_token_budget = n;
    if (deny !== state.providerOptions.denyDataCollection) {
      body.deny_data_collection = deny;
    }
    if (Object.keys(body).length === 0) {
      toast.info(t('nothingToSave'));
      return;
    }
    await patch(body, t('saved'));
  }

  async function handleTest() {
    setTesting(true);
    setTestOk(null);
    const res = await assistantFetch('/test', {
      method: 'POST',
      json: {
        provider,
        model: model.trim(),
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      },
    });
    setTesting(false);
    setTestOk(res.ok);
    if (!res.ok) toast.error(errorText(res.code));
    else toast.success(t('testOk'));
  }

  async function handleReindexAll() {
    setReindexing(true);
    const res = await assistantFetch('/knowledge/documents/reindex', {
      method: 'POST',
    });
    setReindexing(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    toast.success(t('reindexQueued'));
    onReindexDone();
  }

  return (
    <div className="space-y-4">
      {!state.configured ? (
        <div className="border-border bg-muted/40 flex gap-3 rounded-lg border p-4 text-sm">
          <AlertTriangle className="text-muted-foreground mt-0.5 size-4 shrink-0" />
          <div>
            <p className="text-foreground font-medium">{t('notConfigured')}</p>
            <p className="text-muted-foreground mt-1">
              {t('notConfiguredHint')}
            </p>
          </div>
        </div>
      ) : null}

      {reindexRecommended ? (
        <div className="border-border bg-muted/40 flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4 text-sm">
          <p className="text-foreground">{t('reindexRecommended')}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={handleReindexAll}
            disabled={reindexing}
          >
            {reindexing ? <Loader2 className="animate-spin" /> : null}
            {t('reindexAll')}
          </Button>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('providerTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t('provider')}</Label>
            <Select
              value={provider}
              onValueChange={(v) => v && setProvider(v as Provider)}
            >
              <SelectTrigger className="border-border bg-muted text-foreground w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-border bg-popover">
                {PROVIDERS.map((p) => (
                  <SelectItem key={p} value={p}>
                    {t(`providers.${p}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t('model')}</Label>
            <Input
              value={model}
              onChange={(e) => setModel(e.target.value)}
              maxLength={200}
            />
            <p className="text-muted-foreground text-xs">{t('modelHint')}</p>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>{t('apiKey')}</Label>
            <Input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={state.hasKey ? t('keyStored') : t('keyPlaceholder')}
            />
            <p className="text-muted-foreground text-xs">
              {state.hasKey ? t('keyStoredHint') : t('keyHint')}
            </p>
          </div>
          <div className="flex items-center justify-between gap-3 sm:col-span-2">
            <div>
              <p className="text-foreground text-sm font-medium">
                {t('denyData')}
              </p>
              <p className="text-muted-foreground text-xs">
                {t('denyDataHint')}
              </p>
            </div>
            <Switch checked={deny} onCheckedChange={setDeny} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('embeddingsTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t('embeddingsProvider')}</Label>
            <Select
              value={embProvider}
              onValueChange={(v) =>
                v && setEmbProvider(v as 'openai' | 'openrouter')
              }
            >
              <SelectTrigger className="border-border bg-muted text-foreground w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-border bg-popover">
                <SelectItem value="openai">{t('providers.openai')}</SelectItem>
                <SelectItem value="openrouter">
                  {t('providers.openrouter')}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>{t('embeddingsKey')}</Label>
            <Input
              type="password"
              autoComplete="off"
              value={embKey}
              onChange={(e) => setEmbKey(e.target.value)}
              placeholder={
                state.hasEmbeddingsKey ? t('keyStored') : t('keyPlaceholder')
              }
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-muted-foreground text-xs">
                {t('embeddingsHint')}
              </p>
              {state.hasEmbeddingsKey ? (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saving}
                  onClick={() =>
                    patch(
                      { embeddings_api_key: null },
                      t('embeddingsKeyCleared')
                    )
                  }
                >
                  {t('clearKey')}
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('budgetTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t('dailyBudget')}</Label>
            <Input
              type="number"
              min={1}
              step={1}
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              {t('dailyBudgetHint')}
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={handleSave} disabled={saving}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          {t('save')}
        </Button>
        <Button
          variant="outline"
          onClick={handleTest}
          disabled={testing || (!state.hasKey && !apiKey.trim())}
        >
          {testing ? <Loader2 className="animate-spin" /> : null}
          {t('test')}
        </Button>
        {testOk === true ? (
          <span className="text-muted-foreground flex items-center gap-1 text-sm">
            <CheckCircle2 className="size-4" /> {t('testOk')}
          </span>
        ) : null}
      </div>

      <Card>
        <CardContent className="flex items-center justify-between gap-4 pt-4">
          <div>
            <p className="text-foreground text-sm font-medium">
              {t('activeTitle')}
            </p>
            <p className="text-muted-foreground max-w-xl text-xs">
              {state.configured ? t('activeHint') : t('activeBlocked')}
            </p>
          </div>
          <Switch
            checked={state.active}
            disabled={saving || (!state.configured && !state.active)}
            onCheckedChange={(checked) =>
              patch(
                { is_active: checked },
                checked ? t('turnedOn') : t('turnedOff')
              )
            }
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('featuresTitle')}</CardTitle>
          <p className="text-muted-foreground text-xs">{t('featuresHint')}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {ASSISTANT_FEATURES.map((key) => {
            const id = `assistant-feature-${key}`;
            const noEffect = !IMPLEMENTED_ASSISTANT_FEATURES.includes(key);
            const locked = state.featureLocks?.[key] !== undefined;
            return (
              <div
                key={key}
                className="flex items-center justify-between gap-4"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p id={id} className="text-foreground text-sm font-medium">
                      {t(`features.${key}.label`)}
                    </p>
                    {noEffect ? (
                      <Badge id={`${id}-pending`} variant="outline">
                        {t('featurePending', {
                          phase: ASSISTANT_FEATURE_PHASE[key],
                        })}
                      </Badge>
                    ) : null}
                    {locked ? (
                      <Badge variant="secondary">
                        {t('featureLockedBadge')}
                      </Badge>
                    ) : null}
                  </div>
                  <p
                    id={`${id}-hint`}
                    className="text-muted-foreground max-w-xl text-xs"
                  >
                    {t(`features.${key}.hint`)}
                  </p>
                  {locked ? (
                    <p
                      id={`${id}-locked`}
                      className="text-muted-foreground max-w-xl text-xs"
                    >
                      {t('featureLocked', {
                        variable: assistantFeatureEnvName(key),
                      })}
                    </p>
                  ) : null}
                </div>
                <Switch
                  aria-labelledby={id}
                  aria-describedby={[
                    noEffect ? `${id}-pending` : null,
                    `${id}-hint`,
                    locked ? `${id}-locked` : null,
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  checked={
                    locked
                      ? state.features[key]
                      : (pending[key] ?? state.features[key])
                  }
                  disabled={locked || saving || togglingFeature}
                  onCheckedChange={(checked) => toggleFeature(key, checked)}
                />
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
