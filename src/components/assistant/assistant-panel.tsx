'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import {
  AssistantRequestError,
  deleteAssistantThread,
  escalateAssistantThread,
  fetchAssistantAvailability,
  fetchAssistantThread,
  fetchAssistantThreads,
  sendAssistantMessage,
  type AssistantErrorCode,
  type AssistantMessageView,
} from '@/hooks/use-assistant';

import {
  PRIVACY_SEEN_KEY,
  privacyIsUnseen,
  privacySeenValue,
} from '@/lib/platform/assistant/widget/privacy';

import { useAssistantWidget } from './assistant-provider';
import { MessageList } from './message-list';
import { PrivacyNotice } from './privacy-notice';

/** Mesmo teto da rota (`ASSISTANT_MESSAGE_MAX`). */
const MESSAGE_MAX = 2000;

/** Este painel não tem voto e não envia a tela: só o texto base do aviso. */
const OLD_PANEL_TOPICS = { feedback: false, screen: false };

type Confirming = 'delete' | 'escalate' | null;

function codeOf(err: unknown): AssistantErrorCode {
  return err instanceof AssistantRequestError ? err.code : 'generic';
}

export function AssistantPanel({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('Assistant');
  const { availability, setQuota, markUnavailable } = useAssistantWidget();
  // Ref (não estado): marcar 'carregado' não pode re-rodar o efeito e
  // descartar a carga em andamento.
  const loadedRef = useRef(false);

  const [threadId, setThreadId] = useState<string | null>(null);
  const [escalatedThread, setEscalatedThread] = useState(false);
  const [messages, setMessages] = useState<AssistantMessageView[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [showPrivacy, setShowPrivacy] = useState(false);

  const fail = useCallback(
    (err: unknown) => {
      const code = codeOf(err);
      toast.error(t(`errors.${code}`));
      if (code !== 'not_found') return;
      // O 404 é uniforme (A-18): pode ser o fio (apagado em outra aba, pela
      // retenção) ou o assistente. Volta a uma conversa nova e só esconde o
      // widget se a disponibilidade disser que não.
      setThreadId(null);
      setEscalatedThread(false);
      setMessages([]);
      fetchAssistantAvailability()
        .then((a) => {
          if (!a.available) markUnavailable();
        })
        .catch(() => markUnavailable());
    },
    [markUnavailable, t]
  );

  // Primeira abertura: aviso de privacidade e o fio aberto mais recente.
  useEffect(() => {
    if (!open || loadedRef.current) return;
    loadedRef.current = true;
    try {
      const seen = window.localStorage.getItem(PRIVACY_SEEN_KEY);
      if (privacyIsUnseen(seen, OLD_PANEL_TOPICS)) setShowPrivacy(true);
    } catch {
      setShowPrivacy(true);
    }
    let alive = true;
    (async () => {
      try {
        const threads = await fetchAssistantThreads();
        const latest = threads.find((th) => th.status !== 'closed');
        if (!latest || !alive) return;
        const data = await fetchAssistantThread(latest.id);
        if (!alive) return;
        setThreadId(data.thread.id);
        setEscalatedThread(data.thread.status === 'escalated');
        setMessages(data.messages);
      } catch (err) {
        if (alive) fail(err);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, fail]);

  const dismissPrivacy = () => {
    setShowPrivacy(false);
    try {
      window.localStorage.setItem(
        PRIVACY_SEEN_KEY,
        privacySeenValue(
          window.localStorage.getItem(PRIVACY_SEEN_KEY),
          OLD_PANEL_TOPICS
        )
      );
    } catch {
      // Armazenamento bloqueado: o aviso volta na próxima abertura.
    }
  };

  const newThread = () => {
    setThreadId(null);
    setEscalatedThread(false);
    setMessages([]);
    setConfirming(null);
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    const tempId = `pending-${Date.now()}`;
    setSending(true);
    setMessages((prev) => [
      ...prev,
      { id: tempId, role: 'user', content: text, sources: [], pending: true },
    ]);
    try {
      const res = await sendAssistantMessage(threadId, text);
      setThreadId(res.threadId);
      if (res.escalated) setEscalatedThread(true);
      setMessages((prev) => [
        ...prev.map((m) => (m.id === tempId ? { ...m, pending: false } : m)),
        res.message,
      ]);
      setDraft('');
      setQuota(res.quota);
    } catch (err) {
      // A pergunta não foi gravada: some da lista e volta ao campo.
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      fail(err);
    } finally {
      setSending(false);
    }
  };

  const confirmDelete = async () => {
    if (!threadId) return;
    setBusy(true);
    try {
      await deleteAssistantThread(threadId);
      newThread();
      toast.success(t('deleted'));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  const confirmEscalate = async () => {
    if (!threadId) return;
    setBusy(true);
    try {
      const res = await escalateAssistantThread(threadId);
      setEscalatedThread(true);
      toast.success(res.created ? t('escalated') : t('alreadyEscalated'));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  const remaining = availability?.remaining;
  const limit = availability?.limit;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-border border-b p-4 pr-12">
          <SheetTitle>{t('title')}</SheetTitle>
          <SheetDescription>{t('description')}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {showPrivacy ? <PrivacyNotice onDismiss={dismissPrivacy} /> : null}
          <MessageList messages={messages} thinking={sending} />
        </div>

        <div className="border-border space-y-2 border-t p-4">
          {confirming ? (
            <div className="bg-muted/60 space-y-2 rounded-md p-3 text-sm">
              <p>
                {confirming === 'delete'
                  ? escalatedThread
                    ? t('deleteConfirmEscalated')
                    : t('deleteConfirm')
                  : t('escalateConfirm')}
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setConfirming(null)}
                >
                  {t('cancel')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={confirming === 'delete' ? 'destructive' : 'default'}
                  disabled={busy}
                  onClick={
                    confirming === 'delete' ? confirmDelete : confirmEscalate
                  }
                >
                  {t('confirm')}
                </Button>
              </div>
            </div>
          ) : null}

          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <Textarea
              value={draft}
              maxLength={MESSAGE_MAX}
              rows={3}
              placeholder={t('placeholder')}
              aria-label={t('placeholder')}
              disabled={sending}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground text-xs">
                {typeof remaining === 'number' && typeof limit === 'number'
                  ? t('remaining', { remaining, limit })
                  : null}
              </span>
              <Button
                type="submit"
                size="sm"
                disabled={sending || draft.trim().length === 0}
              >
                {t('send')}
              </Button>
            </div>
          </form>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <button
              type="button"
              className="text-primary hover:underline disabled:opacity-50"
              disabled={!threadId || busy || sending}
              onClick={() => setConfirming('escalate')}
            >
              {t('talkToSupport')}
            </button>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50"
              disabled={busy || sending}
              onClick={newThread}
            >
              {t('newThread')}
            </button>
            <button
              type="button"
              className="text-muted-foreground hover:text-destructive hover:underline disabled:opacity-50"
              disabled={!threadId || busy || sending}
              onClick={() => setConfirming('delete')}
            >
              {t('deleteThread')}
            </button>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground ml-auto hover:underline"
              onClick={() => setShowPrivacy((v) => !v)}
            >
              {t('privacyLink')}
            </button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
