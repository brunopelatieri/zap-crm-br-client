'use client';

// ============================================================
// Chaves de API da plataforma em /admin/settings (SPEC 091 F4a, A-12).
//
// Criar e revogar SÓ por aqui, com a sessão do proprietário (as rotas
// `/api/platform/api-keys/**` exigem `requirePlatformOwner()`). O segredo
// aparece uma única vez, no diálogo de criação, e some do estado ao
// fechar. A lista nunca recebe o hash nem o segredo.
//
// A tela oferece só os dois escopos de conta (`platform:read`,
// `platform:accounts:write`); os do assistente chegam na F4b. Não existe
// escopo de exclusão (A-19).
// ============================================================

import { useCallback, useEffect, useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { Copy, KeyRound, Loader2, Plus } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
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
import type { PlatformKeyView, PlatformScope } from '@/lib/platform/api-keys';

import { useConsoleErrorMessage } from './use-console-error';

/** Espelho de `CONSOLE_GRANTABLE_SCOPES` (o módulo é server-only). */
const GRANTABLE: {
  scope: PlatformScope;
  descKey:
    | 'read'
    | 'accountsWrite'
    | 'assistantRead'
    | 'assistantContent'
    | 'assistantConfig';
}[] = [
  { scope: 'platform:read', descKey: 'read' },
  { scope: 'platform:accounts:write', descKey: 'accountsWrite' },
  { scope: 'platform:assistant:read', descKey: 'assistantRead' },
  { scope: 'platform:assistant:content', descKey: 'assistantContent' },
  { scope: 'platform:assistant:config', descKey: 'assistantConfig' },
];

export function PlatformApiKeysCard() {
  const t = useTranslations('Platform.settings.apiKeys');
  const format = useFormatter();
  const errorMessage = useConsoleErrorMessage();
  const [keys, setKeys] = useState<PlatformKeyView[] | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<PlatformKeyView | null>(
    null
  );
  const [revoking, setRevoking] = useState(false);

  // Só `t` nas dependências: `useConsoleErrorMessage()` devolve uma função
  // nova a cada render, e com ela aqui o efeito abaixo buscaria a lista
  // de novo a cada `setKeys`, sem fim. A leitura só falha com
  // `read_failed`, que cai no mesmo texto de `loadFailed`.
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/platform/api-keys', { cache: 'no-store' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(t('loadFailed'));
        setKeys([]);
        return;
      }
      setKeys((payload as { keys: PlatformKeyView[] }).keys);
    } catch {
      toast.error(t('loadFailed'));
      setKeys([]);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const date = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'short', timeStyle: 'short' });

  async function revoke(key: PlatformKeyView) {
    setRevoking(true);
    try {
      const res = await fetch(`/api/platform/api-keys/${key.id}/revoke`, {
        method: 'POST',
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(errorMessage(payload.code, t('revokeFailed')));
        return;
      }
      toast.success(t('revokeSuccess', { name: key.name }));
      setPendingRevoke(null);
      await load();
    } catch {
      toast.error(t('revokeFailed'));
    } finally {
      setRevoking(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle className="text-base">{t('title')}</CardTitle>
          <p className="text-muted-foreground max-w-xl text-sm">
            {t('description')}
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" />
          {t('newKey')}
        </Button>
      </CardHeader>
      <CardContent>
        {keys === null ? (
          <div className="flex justify-center py-6">
            <Loader2 className="text-primary size-5 animate-spin" />
          </div>
        ) : keys.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('empty')}</p>
        ) : (
          <ul className="divide-border divide-y">
            {keys.map((key) => (
              <li
                key={key.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <KeyRound className="text-muted-foreground size-4" />
                    <span className="text-foreground text-sm font-medium">
                      {key.name}
                    </span>
                    <code className="text-muted-foreground text-xs">
                      {key.keyPrefix}…
                    </code>
                    {key.revokedAt ? (
                      <Badge className="border-border bg-muted text-muted-foreground text-[10px] tracking-wide uppercase">
                        {t('revoked')}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {key.scopes.map((scope) => (
                      <Badge
                        key={scope}
                        variant="outline"
                        className="font-mono text-[10px]"
                      >
                        {scope}
                      </Badge>
                    ))}
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {t('created', {
                      date: date(key.createdAt),
                      email: key.createdByEmail,
                    })}
                    {' · '}
                    {key.lastUsedAt
                      ? t('lastUsed', { date: date(key.lastUsedAt) })
                      : t('neverUsed')}
                    {key.revokedAt
                      ? ` · ${t('revokedOn', { date: date(key.revokedAt) })}`
                      : ''}
                  </p>
                </div>
                {key.revokedAt ? null : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPendingRevoke(key)}
                  >
                    {t('revoke')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <CreatePlatformKeyDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => void load()}
      />

      {pendingRevoke ? (
        <Dialog
          open
          onOpenChange={(open) => !open && !revoking && setPendingRevoke(null)}
        >
          <DialogContent className="border-border bg-popover sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-popover-foreground">
                {t('confirmRevokeTitle', { name: pendingRevoke.name })}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t('confirmRevokeBody')}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="ghost"
                disabled={revoking}
                onClick={() => setPendingRevoke(null)}
              >
                {t('cancel')}
              </Button>
              <Button
                variant="destructive"
                disabled={revoking}
                onClick={() => void revoke(pendingRevoke)}
              >
                {revoking ? <Loader2 className="animate-spin" /> : null}
                {t('revoke')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </Card>
  );
}

function CreatePlatformKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const t = useTranslations('Platform.settings.apiKeys');
  const errorMessage = useConsoleErrorMessage();
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<PlatformScope[]>(['platform:read']);
  const [submitting, setSubmitting] = useState(false);
  // Preenchido só depois de criar: troca o formulário pela revelação.
  const [secret, setSecret] = useState<string | null>(null);

  function reset() {
    setName('');
    setScopes(['platform:read']);
    setSubmitting(false);
    setSecret(null);
  }

  function close() {
    reset();
    onOpenChange(false);
  }

  async function create() {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error(t('nameRequired'));
      return;
    }
    if (scopes.length === 0) {
      toast.error(t('scopesRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/platform/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, scopes }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(errorMessage(payload.code, t('createFailed')));
        return;
      }
      setSecret((payload as { secret: string }).secret);
      onCreated();
    } catch {
      toast.error(t('createFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  async function copy() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      toast.success(t('copySuccess'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
        else onOpenChange(true);
      }}
    >
      <DialogContent className="border-border bg-popover sm:max-w-md">
        {secret ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-popover-foreground">
                {t('copyTitle')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t('copyDesc')}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label className="text-muted-foreground">{t('keyLabel')}</Label>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={secret}
                  className="font-mono text-xs"
                  onFocus={(e) => e.currentTarget.select()}
                />
                <Button type="button" variant="outline" onClick={copy}>
                  <Copy className="size-4" />
                  {t('copy')}
                </Button>
              </div>
            </div>
            <DialogFooter>
              <Button onClick={close}>{t('done')}</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-popover-foreground">
                {t('newKeyTitle')}
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                {t('newKeyDesc')}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="platform-key-name">{t('nameLabel')}</Label>
                <Input
                  id="platform-key-name"
                  value={name}
                  maxLength={80}
                  placeholder={t('namePlaceholder')}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>{t('scopesLabel')}</Label>
                {GRANTABLE.map(({ scope, descKey }) => (
                  <label
                    key={scope}
                    className="flex cursor-pointer items-start gap-2 text-sm"
                  >
                    <Checkbox
                      checked={scopes.includes(scope)}
                      onCheckedChange={(checked) =>
                        setScopes((prev) =>
                          checked === true
                            ? [...prev.filter((s) => s !== scope), scope]
                            : prev.filter((s) => s !== scope)
                        )
                      }
                    />
                    <span>
                      <code className="text-xs">{scope}</code>
                      <span className="text-muted-foreground block text-xs">
                        {t(`scopeDescriptions.${descKey}`)}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {scopes.includes('platform:accounts:write') ? (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
                  <p className="text-xs">{t('writeWarning')}</p>
                </div>
              ) : null}
            </div>
            <DialogFooter>
              <Button variant="ghost" onClick={close} disabled={submitting}>
                {t('cancel')}
              </Button>
              <Button onClick={() => void create()} disabled={submitting}>
                {submitting ? <Loader2 className="animate-spin" /> : null}
                {t('create')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
