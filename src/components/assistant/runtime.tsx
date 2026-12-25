'use client';

// ============================================================
// Camada fina sobre o `assistant-ui` (SPEC 093 E-2, §5.4): o estado é do
// widget (`lib/platform/assistant/widget/chat-state.ts`) e o servidor é
// dono dos ids e do histórico. Sem `onEdit` nem `onReload` (E-10).
// ============================================================

import { useEffect, useMemo, type ReactNode } from 'react';
import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
  type AssistantRuntime,
  type ThreadMessageLike,
} from '@assistant-ui/react';

import type { ViewMessage } from '@/lib/platform/assistant/widget/chat-state';

/** O que os componentes de mensagem leem de volta. */
export function viewOf(
  custom: Record<string, unknown>
): ViewMessage | undefined {
  return custom.view as ViewMessage | undefined;
}

export function convertMessage(m: ViewMessage): ThreadMessageLike {
  const text = { type: 'text' as const, text: m.content };
  const metadata = { custom: { view: m } };
  if (m.role === 'user') {
    return { id: m.id, role: 'user', content: [text], metadata };
  }
  return {
    id: m.id,
    role: 'assistant',
    content: [
      text,
      ...m.sources.map((s, i) => ({
        type: 'source' as const,
        sourceType: 'document' as const,
        id: `${m.id}-source-${s.n ?? i}`,
        title: s.title,
        mediaType: 'text/markdown',
      })),
    ],
    status:
      m.status === 'running'
        ? { type: 'running' }
        : { type: 'complete', reason: 'stop' },
    metadata,
  };
}

export function AssistantWidgetRuntime({
  messages,
  isRunning,
  isSendDisabled,
  onSend,
  onStop,
  runtimeRef,
  children,
}: {
  messages: readonly ViewMessage[];
  /** Há resposta sendo desenhada. */
  isRunning: boolean;
  /** Há turno no servidor (mesmo parado na tela) ou a conversa está carregando. */
  isSendDisabled: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  /** Para devolver o texto ao campo quando o envio não pode ser repetido. */
  runtimeRef: React.RefObject<AssistantRuntime | null>;
  children: ReactNode;
}) {
  const adapter = useMemo(
    () => ({
      messages,
      isRunning,
      isSendDisabled,
      convertMessage,
      onNew: async (message: AppendMessage) => {
        const text = message.content
          .map((part) => (part.type === 'text' ? part.text : ''))
          .join('')
          .trim();
        if (text) onSend(text);
      },
      // E-6: "Parar" só deixa de desenhar.
      onCancel: async () => onStop(),
    }),
    [messages, isRunning, isSendDisabled, onSend, onStop]
  );
  const runtime = useExternalStoreRuntime<ViewMessage>(adapter);
  useEffect(() => {
    runtimeRef.current = runtime;
  }, [runtime, runtimeRef]);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      {children}
    </AssistantRuntimeProvider>
  );
}
