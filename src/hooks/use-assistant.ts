'use client';

// ============================================================
// Cliente do widget do assistente (SPEC 091 F3): chamadas às rotas
// `/api/assistant/**`. Nenhuma chave nem configuração passa por aqui: o
// navegador só manda a pergunta e o id do fio.
// ============================================================

import type { AssistantSource } from '@/lib/platform/assistant/citations';
import type { MessageFeedback } from '@/lib/platform/assistant/feedback-types';
import type { AssistantFeatures } from '@/lib/platform/assistant/features';
import type { ScreenPayload } from '@/lib/platform/assistant/screen/catalog';
import {
  ASSISTANT_STREAM_CONTENT_TYPE,
  createAssistantStreamParser,
  parseAssistantStreamEvent,
  type AssistantStreamEvent,
} from '@/lib/platform/assistant/stream-protocol';

export interface AssistantAvailability {
  available: boolean;
  used?: number;
  limit?: number;
  remaining?: number;
  /** Chaves de recurso (SPEC 093 E-19); ausente = desligada. */
  features?: Partial<AssistantFeatures>;
}

export type { AssistantSource };

export interface AssistantMessageView {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: AssistantSource[];
  /** Só na leitura de um fio: o voto da própria pessoa (SPEC 093). */
  feedback?: MessageFeedback | null;
  /** Só no navegador: mensagem ainda não confirmada pelo servidor. */
  pending?: boolean;
}

export interface AssistantThreadSummary {
  id: string;
  title: string | null;
  status: 'open' | 'escalated' | 'closed';
  lastMessageAt: string | null;
}

/** Códigos de erro que o widget traduz (`Assistant.errors.*`). */
export type AssistantErrorCode =
  | 'generic'
  | 'not_found'
  | 'provider_failed'
  | 'unavailable'
  | 'thread_full'
  | 'rate_limited'
  | 'user_daily_limit'
  | 'account_budget_exhausted'
  | 'budget_exhausted'
  | 'quota_exceeded'
  /** Só com stream: caiu antes do fim; o turno pode ter sido gravado. */
  | 'connection_lost';

const KNOWN_CODES: ReadonlySet<string> = new Set<AssistantErrorCode>([
  'provider_failed',
  'unavailable',
  'thread_full',
  'rate_limited',
  'user_daily_limit',
  'account_budget_exhausted',
  'budget_exhausted',
  'quota_exceeded',
]);

export class AssistantRequestError extends Error {
  constructor(readonly code: AssistantErrorCode) {
    super(code);
    this.name = 'AssistantRequestError';
  }
}

async function toError(res: Response): Promise<AssistantRequestError> {
  if (res.status === 404) return new AssistantRequestError('not_found');
  const body = (await res.json().catch(() => null)) as {
    code?: unknown;
  } | null;
  const code =
    typeof body?.code === 'string' && KNOWN_CODES.has(body.code)
      ? (body.code as AssistantErrorCode)
      : res.status === 429
        ? 'rate_limited'
        : 'generic';
  return new AssistantRequestError(code);
}

export async function fetchAssistantAvailability(): Promise<AssistantAvailability> {
  const res = await fetch('/api/assistant/availability', { cache: 'no-store' });
  if (!res.ok) return { available: false };
  const body = (await res
    .json()
    .catch(() => null)) as AssistantAvailability | null;
  return body && body.available === true ? body : { available: false };
}

export async function fetchAssistantThreads(): Promise<
  AssistantThreadSummary[]
> {
  const res = await fetch('/api/assistant/threads', { cache: 'no-store' });
  if (!res.ok) throw await toError(res);
  const body = (await res.json()) as { threads?: AssistantThreadSummary[] };
  return body.threads ?? [];
}

export async function fetchAssistantThread(id: string): Promise<{
  thread: AssistantThreadSummary;
  messages: AssistantMessageView[];
}> {
  const res = await fetch(`/api/assistant/threads/${encodeURIComponent(id)}`, {
    cache: 'no-store',
  });
  if (!res.ok) throw await toError(res);
  return res.json();
}

export interface SendResult {
  threadId: string;
  message: AssistantMessageView;
  escalated: boolean;
  quota: { used: number | null; limit: number | null };
}

export async function sendAssistantMessage(
  threadId: string | null,
  message: string
): Promise<SendResult> {
  const res = await fetch('/api/assistant/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ thread_id: threadId, message }),
  });
  if (!res.ok) throw await toError(res);
  const body = (await res.json()) as {
    thread_id: string;
    message: AssistantMessageView;
    escalated: boolean;
    quota: { used: number | null; limit: number | null };
  };
  return {
    threadId: body.thread_id,
    message: body.message,
    escalated: body.escalated,
    quota: body.quota,
  };
}

/**
 * O envio do painel novo (SPEC 093 E-7): pede stream e entrega os eventos.
 * Servidor que responde JSON (chave `streaming` desligada, outro provedor)
 * vira um único `done`, pelo mesmo caminho. Recusa antes do provedor lança
 * `AssistantRequestError`, como `sendAssistantMessage`.
 */
export async function streamAssistantMessage(
  threadId: string | null,
  message: string,
  onEvent: (event: AssistantStreamEvent) => void,
  /** SPEC 093 F5: a tela atual e se este painel desenha botões. */
  context: { screen: ScreenPayload | null; acceptsActions: boolean }
): Promise<void> {
  const res = await fetch('/api/assistant/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: ASSISTANT_STREAM_CONTENT_TYPE,
    },
    body: JSON.stringify({
      thread_id: threadId,
      message,
      ...(context.screen ? { screen: context.screen } : {}),
      ...(context.acceptsActions ? { accepts_actions: true } : {}),
    }),
  });
  if (!res.ok) throw await toError(res);

  const type = res.headers.get('content-type') ?? '';
  if (!type.includes(ASSISTANT_STREAM_CONTENT_TYPE)) {
    const body = (await res.json().catch(() => null)) as object | null;
    // O 200 chegou pela metade: o turno pode ter sido gravado.
    if (!body) throw new AssistantRequestError('connection_lost');
    const event = parseAssistantStreamEvent(
      JSON.stringify({ ...body, type: 'done' })
    );
    if (!event) throw new AssistantRequestError('generic');
    onEvent(event);
    return;
  }

  const reader = res.body?.getReader();
  if (!reader) throw new AssistantRequestError('connection_lost');
  const decoder = new TextDecoder();
  const parser = createAssistantStreamParser();
  for (;;) {
    const chunk = await reader.read().catch(() => null);
    if (!chunk || chunk.done) break;
    for (const event of parser.push(
      decoder.decode(chunk.value, { stream: true })
    )) {
      onEvent(event);
      if (event.type === 'done' || event.type === 'error') {
        void reader.cancel().catch(() => {});
        return;
      }
    }
  }
  // Acabou sem `done` nem `error`: falha de conexão.
  throw new AssistantRequestError('connection_lost');
}

/** Passou disso, o voto é dado como não gravado e a tela volta. */
const FEEDBACK_TIMEOUT_MS = 15_000;

/** Grava, troca ou retira (`null`) o voto numa resposta (SPEC 093 §5.3). */
export async function putAssistantFeedback(
  messageId: string,
  vote: MessageFeedback | null
): Promise<void> {
  const res = await fetch(
    `/api/assistant/messages/${encodeURIComponent(messageId)}/feedback`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(vote ?? { rating: null }),
      signal: AbortSignal.timeout(FEEDBACK_TIMEOUT_MS),
    }
  );
  if (!res.ok) throw await toError(res);
}

export async function deleteAssistantThread(id: string): Promise<void> {
  const res = await fetch(`/api/assistant/threads/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw await toError(res);
}

export async function escalateAssistantThread(
  threadId: string
): Promise<{ created: boolean }> {
  const res = await fetch('/api/assistant/escalate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ thread_id: threadId }),
  });
  if (!res.ok) throw await toError(res);
  const body = (await res.json()) as { created?: boolean };
  return { created: body.created === true };
}
