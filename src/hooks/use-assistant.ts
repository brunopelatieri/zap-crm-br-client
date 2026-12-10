'use client';

// ============================================================
// Cliente do widget do assistente (SPEC 091 F3): chamadas às rotas
// `/api/assistant/**`. Nenhuma chave nem configuração passa por aqui: o
// navegador só manda a pergunta e o id do fio.
// ============================================================

export interface AssistantAvailability {
  available: boolean;
  used?: number;
  limit?: number;
  remaining?: number;
}

export interface AssistantSource {
  title: string;
}

export interface AssistantMessageView {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: AssistantSource[];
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
  | 'quota_exceeded';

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
