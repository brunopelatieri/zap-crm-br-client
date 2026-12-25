'use client';

// ============================================================
// Painel novo do assistente (SPEC 093 F2), atrás da chave `ui_v2`.
// Carregado sob demanda por `assistant-button.tsx`; com a chave desligada,
// nada daqui vai ao navegador. Só apresenta e despacha: as regras estão em
// `lib/platform/assistant/widget/`.
//
// Fica montado depois da primeira abertura: fechar o painel no meio da
// resposta não a interrompe (E-6).
// ============================================================

import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import type { AssistantRuntime } from '@assistant-ui/react';
import { XIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import {
  AssistantRequestError,
  deleteAssistantThread,
  escalateAssistantThread,
  fetchAssistantAvailability,
  fetchAssistantThread,
  fetchAssistantThreads,
  putAssistantFeedback,
  streamAssistantMessage,
  type AssistantErrorCode,
  type AssistantThreadSummary,
} from '@/hooks/use-assistant';
import type {
  FeedbackRating,
  MessageFeedback,
} from '@/lib/platform/assistant/feedback-types';
import {
  assistantActionHref,
  type AssistantAction,
} from '@/lib/platform/assistant/screen/actions';
import {
  CHAT_INITIAL,
  canRetry,
  chatReducer,
  phaseKey,
  viewMessages,
  type ViewMessage,
} from '@/lib/platform/assistant/widget/chat-state';
import {
  createVoteSender,
  toggleVote,
  type Vote,
} from '@/lib/platform/assistant/widget/feedback';
import { markdownToPlainText } from '@/lib/platform/assistant/widget/plain-text';
import {
  PRIVACY_SEEN_KEY,
  privacyIsUnseen,
  privacySeenValue,
  type PrivacyTopics,
} from '@/lib/platform/assistant/widget/privacy';

import { useAssistantWidget } from './assistant-provider';
import { AssistantComposer } from './composer';
import { ConfirmBox } from './confirm-box';
import { findAnchor, highlightElement } from './highlight';
import type { MessageHandlers, MessageOptions } from './message';
import { PrivacyNotice } from './privacy-notice';
import { AssistantWidgetRuntime } from './runtime';
import { currentScreen, useScreenRegistry } from './screen-context';
import { AssistantThread } from './thread';
import { AssistantThreadList } from './thread-list';

type Confirming = 'delete' | 'escalate' | null;

function codeOf(err: unknown): AssistantErrorCode {
  return err instanceof AssistantRequestError ? err.code : 'generic';
}

function privacyUnseen(topics: PrivacyTopics): boolean {
  try {
    return privacyIsUnseen(
      window.localStorage.getItem(PRIVACY_SEEN_KEY),
      topics
    );
  } catch {
    return true;
  }
}

export default function AssistantPanelV2({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('Assistant');
  const { availability, setQuota, markUnavailable } = useAssistantWidget();
  const markdown = availability?.features?.markdown === true;
  const citations = availability?.features?.citations === true;
  const feedback = availability?.features?.feedback === true;
  const screenContext = availability?.features?.screen_context === true;
  const actions = availability?.features?.actions === true;
  const router = useRouter();
  const registry = useScreenRegistry();

  const [state, dispatch] = useReducer(chatReducer, CHAT_INITIAL);
  const [threads, setThreads] = useState<AssistantThreadSummary[] | null>(null);
  const [showList, setShowList] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState<Confirming>(null);
  // Só roda no navegador: o painel nasce do clique no botão.
  const [showPrivacy, setShowPrivacy] = useState(() =>
    privacyUnseen({ feedback, screen: screenContext })
  );

  const runtimeRef = useRef<AssistantRuntime | null>(null);
  const sendingRef = useRef(false);
  const turnSeq = useRef(0);
  const loadSeq = useRef(0);
  const loadedRef = useRef(false);
  /**
   * O elemento a destacar assim que o painel terminar de fechar. Só é limpo
   * ao reabrir: o Dialog pede o `finalFocus` depois do
   * `onOpenChangeComplete`.
   */
  const highlightRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) highlightRef.current = null;
  }, [open]);

  const fail = useCallback(
    (err: unknown) => {
      const code = codeOf(err);
      toast.error(t(`errors.${code}`));
      if (code !== 'not_found') return;
      // 404 uniforme (SPEC 091 A-18): o fio ou o assistente sumiu.
      dispatch({ type: 'clear' });
      fetchAssistantAvailability()
        .then((a) => {
          if (!a.available) markUnavailable();
        })
        .catch(() => markUnavailable());
    },
    [markUnavailable, t]
  );

  /**
   * Abre uma conversa; sem id, a aberta mais recente. Com `keep`, relê a que
   * já está na tela: se a leitura falhar, nada some.
   */
  const openThread = useCallback(
    async (id: string | null, keep = false) => {
      const load = ++loadSeq.current;
      dispatch({ type: 'loading', load, keep });
      try {
        const target =
          id ??
          (await fetchAssistantThreads()).find((th) => th.status !== 'closed')
            ?.id;
        const data = target ? await fetchAssistantThread(target) : null;
        dispatch({
          type: 'loaded',
          load,
          thread: data?.thread ?? null,
          messages: data?.messages ?? [],
        });
      } catch (err) {
        if (!keep) {
          dispatch({ type: 'loaded', load, thread: null, messages: [] });
        }
        fail(err);
      }
    },
    [fail]
  );

  useEffect(() => {
    if (loadedRef.current) return;
    loadedRef.current = true;
    void openThread(null);
  }, [openThread]);

  const refreshList = useCallback(async () => {
    setThreads(null);
    try {
      setThreads(await fetchAssistantThreads());
    } catch (err) {
      setThreads([]);
      fail(err);
    }
  }, [fail]);

  const openList = useCallback(() => {
    setConfirming(null);
    setShowList(true);
    void refreshList();
  }, [refreshList]);

  const threadId = state.threadId;
  const send = useCallback(
    async (question: string) => {
      if (sendingRef.current) return;
      sendingRef.current = true;
      const turnId = ++turnSeq.current;
      setConfirming(null);
      dispatch({ type: 'send', turnId, question });
      try {
        await streamAssistantMessage(
          threadId,
          question,
          (event) => {
            dispatch({ type: 'event', turnId, event });
            if (event.type === 'done') setQuota(event.quota);
          },
          {
            screen: screenContext ? currentScreen(registry) : null,
            acceptsActions: actions,
          }
        );
      } catch (err) {
        const code = codeOf(err);
        if (code === 'not_found') fail(err);
        else dispatch({ type: 'failed', turnId, code });
        // Sem "tentar de novo", o texto volta ao campo para não se perder.
        // Um rascunho novo, escrito durante a resposta, não é sobrescrito.
        const composer = runtimeRef.current?.thread.composer;
        if (!canRetry(code) && !composer?.getState().text.trim()) {
          composer?.setText(question);
        }
      } finally {
        sendingRef.current = false;
      }
    },
    [threadId, setQuota, fail, screenContext, actions, registry]
  );

  const stop = useCallback(() => dispatch({ type: 'stop' }), []);

  // E-12: o botão só abre uma tela ou aponta um elemento. O painel cobre a
  // tela, então fecha; a conversa continua ao reabrir.
  const onAction = useCallback(
    (action: AssistantAction) => {
      const href = assistantActionHref(action);
      if (href !== null) {
        if (
          registry.hasUnsaved() &&
          !window.confirm(t('actions.unsavedConfirm'))
        ) {
          return;
        }
        onOpenChange(false);
        router.push(href);
        return;
      }
      if (action.name !== 'highlight') return;
      const target = findAnchor(action.args.anchor);
      if (!target) {
        toast.info(t('actions.highlightMissing'));
        return;
      }
      highlightRef.current = target;
      onOpenChange(false);
    },
    [registry, onOpenChange, router, t]
  );

  const [voteSender] = useState(() =>
    createVoteSender({
      put: putAssistantFeedback,
      apply: (messageId, vote) => dispatch({ type: 'vote', messageId, vote }),
    })
  );
  const sendVote = useCallback(
    async (messageId: string, shown: Vote, next: Vote) => {
      const result = await voteSender.send(messageId, shown, next);
      if (result === 'failed') toast.error(t('feedback.failed'));
      return result;
    },
    [voteSender, t]
  );
  const onVote = useCallback(
    (message: ViewMessage, clicked: FeedbackRating) => {
      const shown = message.feedback ?? null;
      void sendVote(message.id, shown, toggleVote(shown, clicked));
    },
    [sendVote]
  );
  const onVoteDetails = useCallback(
    (message: ViewMessage, vote: MessageFeedback) =>
      sendVote(message.id, message.feedback ?? null, vote),
    [sendVote]
  );

  const handlers = useMemo<MessageHandlers>(
    () => ({
      onRetry: (question) => void send(question),
      // Conversa nova não tem id: a lista mostra se ela foi gravada.
      onReload: () => (threadId ? void openThread(threadId, true) : openList()),
      onReveal: (messageId) => dispatch({ type: 'reveal', messageId }),
      onVote,
      onVoteDetails,
      onAction,
    }),
    [send, threadId, openThread, openList, onVote, onVoteDetails, onAction]
  );
  const options = useMemo<MessageOptions>(
    () => ({ markdown, citations, feedback, actions }),
    [markdown, citations, feedback, actions]
  );

  const { messages: stored, turn, failure, answered } = state;
  const view = useMemo(
    () => viewMessages({ messages: stored, turn, failure }),
    [stored, turn, failure]
  );
  const inFlight = turn !== null;
  const isRunning = inFlight && turn.frozen === null;

  const announcement = isRunning
    ? t(`phase.${phaseKey(turn.stream.phase, turn.stream.tool)}`)
    : answered
      ? t('announceAnswer', {
          answer: markdown
            ? markdownToPlainText(answered.content)
            : answered.content,
        })
      : '';

  const dismissPrivacy = () => {
    setShowPrivacy(false);
    try {
      window.localStorage.setItem(
        PRIVACY_SEEN_KEY,
        privacySeenValue(window.localStorage.getItem(PRIVACY_SEEN_KEY), {
          feedback,
          screen: screenContext,
        })
      );
    } catch {
      // Armazenamento bloqueado: o aviso volta na próxima abertura.
    }
  };

  const newThread = () => {
    setConfirming(null);
    setShowList(false);
    dispatch({ type: 'clear' });
  };

  const removeThread = async (id: string) => {
    try {
      await deleteAssistantThread(id);
      if (id === threadId) dispatch({ type: 'clear' });
      toast.success(t('deleted'));
      setThreads((prev) => prev?.filter((th) => th.id !== id) ?? prev);
    } catch (err) {
      // Outra conversa que já não existe: sai da lista e a aberta fica.
      if (id !== threadId && codeOf(err) === 'not_found') {
        toast.error(t('errors.not_found'));
        setThreads((prev) => prev?.filter((th) => th.id !== id) ?? prev);
        return;
      }
      fail(err);
    }
  };

  const confirm = async () => {
    if (!threadId) return;
    setBusy(true);
    try {
      if (confirming === 'delete') {
        await removeThread(threadId);
      } else {
        const res = await escalateAssistantThread(threadId);
        dispatch({ type: 'escalated' });
        toast.success(res.created ? t('escalated') : t('alreadyEscalated'));
      }
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
      setConfirming(null);
    }
  };

  const locked = busy || inFlight;

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen && highlightRef.current) {
          highlightElement(highlightRef.current);
        }
      }}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        // No destaque, o foco vai ao elemento apontado; senão, ao botão.
        finalFocus={() => highlightRef.current ?? true}
        className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        <SheetHeader className="border-border border-b p-4 pr-12">
          <SheetTitle>{t('title')}</SheetTitle>
          <SheetDescription>{t('description')}</SheetDescription>
        </SheetHeader>
        <SheetClose
          render={
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="absolute top-3 right-3"
              aria-label={t('close')}
            />
          }
        >
          <XIcon aria-hidden />
        </SheetClose>

        <AssistantWidgetRuntime
          messages={view}
          isRunning={isRunning}
          isSendDisabled={locked || state.loading}
          onSend={send}
          onStop={stop}
          onVote={feedback ? onVote : undefined}
          runtimeRef={runtimeRef}
        >
          {showList ? (
            <AssistantThreadList
              threads={threads}
              currentId={threadId}
              disabled={locked}
              onBack={() => setShowList(false)}
              onNew={newThread}
              onOpen={(id) => {
                setShowList(false);
                void openThread(id);
              }}
              onDelete={removeThread}
            />
          ) : (
            <>
              <AssistantThread
                options={options}
                handlers={handlers}
                isEmpty={view.length === 0}
                loading={state.loading}
                announcement={announcement}
              >
                {showPrivacy ? (
                  <PrivacyNotice
                    onDismiss={dismissPrivacy}
                    feedback={feedback}
                    screen={screenContext}
                  />
                ) : null}
              </AssistantThread>

              <div className="border-border space-y-2 border-t p-4">
                {confirming ? (
                  <ConfirmBox
                    text={
                      confirming === 'escalate'
                        ? t('escalateConfirm')
                        : state.escalated
                          ? t('deleteConfirmEscalated')
                          : t('deleteConfirm')
                    }
                    destructive={confirming === 'delete'}
                    busy={busy}
                    onCancel={() => setConfirming(null)}
                    onConfirm={() => void confirm()}
                  />
                ) : null}

                <AssistantComposer
                  isRunning={isRunning}
                  remaining={availability?.remaining}
                  limit={availability?.limit}
                />

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <button
                    type="button"
                    className="text-primary hover:underline disabled:opacity-50"
                    disabled={!threadId || locked}
                    onClick={() => setConfirming('escalate')}
                  >
                    {t('talkToSupport')}
                  </button>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground hover:underline"
                    onClick={openList}
                  >
                    {t('conversations')}
                  </button>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50"
                    disabled={locked}
                    onClick={newThread}
                  >
                    {t('newThread')}
                  </button>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-destructive hover:underline disabled:opacity-50"
                    disabled={!threadId || locked}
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
            </>
          )}
        </AssistantWidgetRuntime>
      </SheetContent>
    </Sheet>
  );
}
