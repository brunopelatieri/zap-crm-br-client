// ============================================================
// Eventos do stream de `POST /api/assistant/messages` (SPEC 093 §5.3).
//
// Cada evento é `data: <json>\n\n`. Ordem normal:
//   start → status/text (com `reset` quando um passo pede ferramenta) →
//   done | error
//
// Regras do cliente, que `applyAssistantStreamEvent` já segue:
//   * evento desconhecido ou malformado é ignorado (servidor mais novo);
//   * `done` SEMPRE substitui o que foi mostrado: `message.content` é o
//     texto gravado;
//   * ordem inesperada não quebra: depois de `done`/`error` nada mais conta;
//   * o stream que acaba sem `done` nem `error` é falha de conexão, e o turno
//     pode ter sido gravado: reler o fio.
//
// Puro e sem dependência de servidor: o widget importa este arquivo.
// ============================================================

import { parseAssistantSources, type AssistantSource } from './citations';

export type AssistantStreamPhase = 'retrieving' | 'tool' | 'answering';
export type AssistantStreamErrorCode =
  'provider_failed' | 'unavailable' | 'error';

export interface AssistantStreamMessage {
  id: string;
  role: 'assistant';
  content: string;
  /** Com `n`: citada no texto como `[n]`. Só com `title`: sem citação. */
  sources: AssistantSource[];
  actions: { id: string; name: string; args: Record<string, unknown> }[];
}

export interface AssistantStreamDone {
  type: 'done';
  thread_id: string;
  message: AssistantStreamMessage;
  escalated: boolean;
  quota: { used: number | null; limit: number | null };
  /** Algum texto mostrado durante o stream sumiu ou foi trocado. */
  replaced: boolean;
}

export type AssistantStreamEvent =
  | { type: 'start'; turn_id: string }
  | { type: 'status'; phase: AssistantStreamPhase; tool?: string }
  | { type: 'text'; delta: string }
  | { type: 'reset' }
  | AssistantStreamDone
  | { type: 'error'; code: AssistantStreamErrorCode };

export const ASSISTANT_STREAM_CONTENT_TYPE = 'text/event-stream';

/** O cliente pediu stream? O curinga não conta: quem não pede recebe JSON. */
export function acceptsAssistantStream(accept: string | null): boolean {
  return (accept ?? '')
    .split(',')
    .some(
      (part) =>
        part.split(';')[0].trim().toLowerCase() ===
        ASSISTANT_STREAM_CONTENT_TYPE
    );
}

export function encodeAssistantStreamEvent(e: AssistantStreamEvent): string {
  // JSON.stringify escapa quebras de linha: um evento é sempre uma linha.
  return `data: ${JSON.stringify(e)}\n\n`;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const intOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

/** O evento conferido campo a campo, ou `null` (desconhecido, malformado). */
export function parseAssistantStreamEvent(
  json: string
): AssistantStreamEvent | null {
  let e: unknown;
  try {
    e = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isObject(e)) return null;
  switch (e.type) {
    case 'start':
      return typeof e.turn_id === 'string'
        ? { type: 'start', turn_id: e.turn_id }
        : null;
    case 'status':
      return e.phase === 'retrieving' ||
        e.phase === 'tool' ||
        e.phase === 'answering'
        ? {
            type: 'status',
            phase: e.phase,
            ...(typeof e.tool === 'string' ? { tool: e.tool } : {}),
          }
        : null;
    case 'text':
      return typeof e.delta === 'string'
        ? { type: 'text', delta: e.delta }
        : null;
    case 'reset':
      return { type: 'reset' };
    case 'error':
      return {
        type: 'error',
        code:
          e.code === 'provider_failed' || e.code === 'unavailable'
            ? e.code
            : 'error',
      };
    case 'done': {
      const m = e.message;
      if (
        typeof e.thread_id !== 'string' ||
        !isObject(m) ||
        typeof m.id !== 'string' ||
        typeof m.content !== 'string'
      ) {
        return null;
      }
      const quota = isObject(e.quota) ? e.quota : {};
      return {
        type: 'done',
        thread_id: e.thread_id,
        message: {
          id: m.id,
          role: 'assistant',
          content: m.content,
          sources: parseAssistantSources(m.sources),
          actions: (Array.isArray(m.actions) ? m.actions : []).filter(
            (a): a is AssistantStreamMessage['actions'][number] =>
              isObject(a) &&
              typeof a.id === 'string' &&
              typeof a.name === 'string' &&
              isObject(a.args)
          ),
        },
        escalated: e.escalated === true,
        quota: { used: intOrNull(quota.used), limit: intOrNull(quota.limit) },
        replaced: e.replaced === true,
      };
    }
    default:
      return null;
  }
}

/**
 * Analisador incremental: recebe pedaços de texto JÁ decodificados (use
 * `TextDecoder` com `{ stream: true }`), cortados em qualquer lugar, e
 * devolve os eventos completos.
 */
export function createAssistantStreamParser(): {
  push(chunk: string): AssistantStreamEvent[];
} {
  let pending = '';
  return {
    push(chunk) {
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      const out: AssistantStreamEvent[] = [];
      for (const line of lines) {
        // O nosso codificador põe o evento inteiro numa linha `data:`.
        if (!line.startsWith('data:')) continue;
        const event = parseAssistantStreamEvent(line.slice(5).trim());
        if (event) out.push(event);
      }
      return out;
    },
  };
}

/** O que a tela mostra enquanto o turno corre. */
export interface AssistantStreamState {
  phase: AssistantStreamPhase | null;
  tool: string | null;
  /** Texto provisório; depois de `done`, o gravado. */
  text: string;
  done: AssistantStreamDone | null;
  error: AssistantStreamErrorCode | null;
}

export const ASSISTANT_STREAM_INITIAL: AssistantStreamState = Object.freeze({
  phase: null,
  tool: null,
  text: '',
  done: null,
  error: null,
});

export function applyAssistantStreamEvent(
  state: AssistantStreamState,
  event: AssistantStreamEvent
): AssistantStreamState {
  if (state.done || state.error) return state;
  switch (event.type) {
    case 'start':
      return state;
    case 'status':
      return { ...state, phase: event.phase, tool: event.tool ?? null };
    case 'text':
      return { ...state, text: state.text + event.delta };
    case 'reset':
      return { ...state, text: '' };
    case 'done':
      return {
        ...state,
        phase: null,
        tool: null,
        text: event.message.content,
        done: event,
      };
    case 'error':
      return { ...state, phase: null, tool: null, error: event.code };
  }
}
