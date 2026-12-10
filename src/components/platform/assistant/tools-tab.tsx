'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { PLATFORM_DIAGNOSTIC_TOOLS } from '@/lib/platform/assistant/diagnostic-tools';

import { assistantFetch, useAssistantError } from './assistant-api';

interface ToolState {
  tool: (typeof PLATFORM_DIAGNOSTIC_TOOLS)[number];
  enabled: boolean;
  config: Record<string, unknown>;
}

/**
 * Aba Ferramentas (SPEC 091 A-8): as seis de diagnóstico do catálogo, todas
 * SOMENTE leitura e executadas com a sessão do usuário (RLS) no widget. Aqui
 * só se liga e se ajusta a configuração; a execução é da F3.
 */
export function ToolsTab() {
  const t = useTranslations('Platform.assistant.tools');
  const errorText = useAssistantError();
  const [tools, setTools] = useState<ToolState[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await assistantFetch<{ tools: ToolState[] }>('/tools');
    setLoading(false);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    setTools(res.data.tools);
    setDrafts(
      Object.fromEntries(
        res.data.tools.map((x) => [x.tool, JSON.stringify(x.config, null, 2)])
      )
    );
  }, [errorText]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function update(tool: string, body: Record<string, unknown>) {
    setBusy(tool);
    const res = await assistantFetch<{ tool: ToolState }>('/tools', {
      method: 'PATCH',
      json: { tool, ...body },
    });
    setBusy(null);
    if (!res.ok) {
      toast.error(errorText(res.code));
      return;
    }
    toast.success(t('saved'));
    await load();
  }

  function saveConfig(tool: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(drafts[tool] || '{}');
    } catch {
      toast.error(t('configInvalid'));
      return;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      toast.error(t('configInvalid'));
      return;
    }
    void update(tool, { config: parsed });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-muted-foreground text-sm">{t('hint')}</p>
        {loading ? (
          <Loader2 className="text-primary size-5 animate-spin" />
        ) : (
          <ul className="divide-border divide-y">
            {tools.map((tool) => (
              <li key={tool.tool} className="space-y-3 py-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-foreground text-sm font-medium">
                      {t(`items.${tool.tool}.label`)}
                    </p>
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {t(`items.${tool.tool}.description`)}
                    </p>
                    <p className="text-muted-foreground mt-1 font-mono text-[11px]">
                      {tool.tool}
                    </p>
                  </div>
                  <Switch
                    checked={tool.enabled}
                    disabled={busy === tool.tool}
                    onCheckedChange={(v) => update(tool.tool, { enabled: v })}
                  />
                </div>
                <details className="text-sm">
                  <summary className="text-muted-foreground cursor-pointer text-xs">
                    {t('configSummary')}
                  </summary>
                  <div className="mt-2 space-y-2">
                    <Textarea
                      rows={4}
                      value={drafts[tool.tool] ?? '{}'}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [tool.tool]: e.target.value,
                        }))
                      }
                      className="font-mono text-xs"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy === tool.tool}
                      onClick={() => saveConfig(tool.tool)}
                    >
                      {t('saveConfig')}
                    </Button>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
