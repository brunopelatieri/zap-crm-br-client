// ============================================================
// Estado da conversa no painel novo (SPEC 093 §5.4). O componente só
// despacha e desenha; as regras ficam aqui.
//
//   * `done` é a verdade: o texto gravado substitui o que foi desenhado;
//   * `reset` limpa o texto provisório; `error` vira falha com a pergunta
//     guardada para "tentar de novo" (nada foi gravado);
//   * "Parar" só congela o desenho (E-6): o turno segue no servidor;
//   * evento de um turno que já não é o atual é ignorado.
//
// Puro: sem React, sem rede.
// ============================================================

import { parseAssistantActions, type AssistantAction } from '../screen/actions';
import {
  ASSISTANT_STREAM_INITIAL,
  applyAssistantStreamEvent,
  type AssistantStreamEvent,
  type AssistantStreamPhase,
  type AssistantStreamState,
} from '../stream-protocol';
import { parseVote, type Vote } from './feedback';
import { parseSources, type WidgetSource } from './sources';

export type ChatErrorCode =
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
  | 'connection_lost';

/** O que um envio pode resolver sozinho se repetido. */
const RETRIABLE: ReadonlySet<ChatErrorCode> = new Set<ChatErrorCode>([
  'generic',
  'provider_failed',
  'unavailable',
  'rate_limited',
]);

export const canRetry = (code: ChatErrorCode): boolean => RETRIABLE.has(code);

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: WidgetSource[];
  /** O voto da própria pessoa, só em resposta. */
  feedback?: Vote;
  /**
   * A pessoa parou o desenho aqui: a tela mostra este trecho até ela pedir a
   * resposta inteira.
   */
  held?: string;
  /** Botões propostos (SPEC 093 E-12); ausente = nenhum. */
  actions?: AssistantAction[];
}

/** `actions` só entra na mensagem quando há botão. */
function withActions(raw: unknown): { actions?: AssistantAction[] } {
  const actions = parseAssistantActions(raw);
  return actions.length > 0 ? { actions } : {};
}

export interface PendingTurn {
  id: number;
  question: string;
  stream: AssistantStreamState;
  /** Texto congelado pelo "Parar"; `null` enquanto desenha. */
  frozen: string | null;
}

export interface ChatFailure {
  question: string;
  code: ChatErrorCode;
}

export interface ChatState {
  threadId: string | null;
  escalated: boolean;
  messages: ChatMessage[];
  turn: PendingTurn | null;
  failure: ChatFailure | null;
  loading: boolean;
  /**
   * A carga pedida por último. Enviar ou começar conversa a zera: carga
   * atrasada não sobrescreve.
   */
  load: number;
  /** A última resposta que terminou agora (para o leitor de tela). */
  answered: ChatMessage | null;
}

export const CHAT_INITIAL: ChatState = {
  threadId: null,
  escalated: false,
  messages: [],
  turn: null,
  failure: null,
  loading: false,
  load: 0,
  answered: null,
};

/** A mensagem como as rotas `GET /api/assistant/threads/{id}` a devolvem. */
export interface LoadedMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: unknown;
  feedback?: unknown;
  actions?: unknown;
}

export interface LoadedThread {
  id: string;
  status: 'open' | 'escalated' | 'closed';
}

export type ChatAction =
  | { type: 'send'; turnId: number; question: string }
  | { type: 'event'; turnId: number; event: AssistantStreamEvent }
  | { type: 'failed'; turnId: number; code: ChatErrorCode }
  | { type: 'stop' }
  | { type: 'reveal'; messageId: string }
  | { type: 'clear' }
  /** `keep`: releitura da conversa aberta, sem limpar a tela enquanto vem. */
  | { type: 'loading'; load: number; keep?: boolean }
  | {
      type: 'loaded';
      load: number;
      thread: LoadedThread | null;
      messages: LoadedMessage[];
    }
  | { type: 'escalated' }
  /** O voto como a tela deve mostrá-lo (`widget/feedback.ts` decide). */
  | { type: 'vote'; messageId: string; vote: Vote };

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case 'send':
      if (state.turn) return state;
      return {
        ...state,
        turn: {
          id: action.turnId,
          question: action.question,
          stream: ASSISTANT_STREAM_INITIAL,
          frozen: null,
        },
        failure: null,
        loading: false,
        answered: null,
        load: 0,
      };

    case 'event': {
      const turn = state.turn;
      if (!turn || turn.id !== action.turnId) return state;
      const stream = applyAssistantStreamEvent(turn.stream, action.event);
      if (stream.error) {
        return {
          ...state,
          turn: null,
          failure: {
            question: turn.question,
            code: stream.error === 'error' ? 'generic' : stream.error,
          },
        };
      }
      if (!stream.done) return { ...state, turn: { ...turn, stream } };

      const { done } = stream;
      const content = done.message.content;
      // O que foi congelado só continua valendo se for o começo do texto
      // gravado; senão o servidor o trocou e vale o gravado.
      const held =
        turn.frozen !== null &&
        turn.frozen !== content &&
        content.startsWith(turn.frozen)
          ? turn.frozen
          : undefined;
      const answer: ChatMessage = {
        id: done.message.id,
        role: 'assistant',
        content,
        sources: parseSources(done.message.sources),
        ...withActions(done.message.actions),
        ...(held !== undefined ? { held } : {}),
      };
      return {
        ...state,
        threadId: done.thread_id,
        escalated: state.escalated || done.escalated,
        turn: null,
        messages: [
          ...state.messages,
          {
            id: `local-${turn.id}`,
            role: 'user',
            content: turn.question,
            sources: [],
          },
          answer,
        ],
        answered: held === undefined ? answer : null,
      };
    }

    case 'failed':
      if (!state.turn || state.turn.id !== action.turnId) return state;
      return {
        ...state,
        turn: null,
        failure: { question: state.turn.question, code: action.code },
      };

    case 'stop':
      if (!state.turn || state.turn.frozen !== null) return state;
      return {
        ...state,
        turn: { ...state.turn, frozen: state.turn.stream.text },
      };

    case 'reveal':
      return {
        ...state,
        messages: state.messages.map((m) => {
          if (m.id !== action.messageId) return m;
          const full = { ...m };
          delete full.held;
          return full;
        }),
      };

    case 'clear':
      return CHAT_INITIAL;

    case 'loading':
      return action.keep
        ? { ...state, load: action.load }
        : { ...CHAT_INITIAL, loading: true, load: action.load };

    case 'loaded':
      // Chegou depois de a pessoa enviar ou trocar de conversa: descarta.
      if (action.load !== state.load) return state;
      return {
        ...state,
        loading: false,
        failure: null,
        threadId: action.thread?.id ?? null,
        escalated: action.thread?.status === 'escalated',
        messages: action.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
          sources: parseSources(m.sources),
          feedback: parseVote(m.feedback),
          ...withActions(m.actions),
        })),
      };

    case 'escalated':
      return { ...state, escalated: true };

    case 'vote':
      // Resposta de outra conversa (a pessoa trocou no meio): nada muda.
      if (!state.messages.some((m) => m.id === action.messageId)) return state;
      return {
        ...state,
        messages: state.messages.map((m) =>
          m.id === action.messageId ? { ...m, feedback: action.vote } : m
        ),
      };
  }
}

export type ViewStatus = 'done' | 'running' | 'stopped' | 'sending' | 'failed';

export interface ViewMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: WidgetSource[];
  status: ViewStatus;
  feedback?: Vote;
  /** Só na resposta mostrada inteira. */
  actions?: AssistantAction[];
  /** Só na resposta em andamento. */
  phase?: AssistantStreamPhase | null;
  tool?: string | null;
  /** Só na resposta que falhou. */
  errorCode?: ChatErrorCode;
  /** Só na resposta que falhou: o que "tentar de novo" envia. */
  question?: string;
  /** Há mais texto gravado do que o mostrado ("Parar"). */
  held?: boolean;
}

const user = (
  id: string,
  content: string,
  status: ViewStatus
): ViewMessage => ({ id, role: 'user', content, sources: [], status });

/** A conversa como a tela a desenha: gravadas, em andamento e falha. */
export function viewMessages(
  state: Pick<ChatState, 'messages' | 'turn' | 'failure'>
): ViewMessage[] {
  const out: ViewMessage[] = state.messages.map((m) => ({
    id: m.id,
    role: m.role,
    content: m.held ?? m.content,
    sources: m.held === undefined ? m.sources : [],
    status: m.held === undefined ? 'done' : 'stopped',
    ...(m.feedback ? { feedback: m.feedback } : {}),
    ...(m.held === undefined ? {} : { held: true }),
    ...(m.held === undefined && m.actions ? { actions: m.actions } : {}),
  }));
  const { turn, failure } = state;
  if (turn) {
    const stopped = turn.frozen !== null;
    out.push(user(`local-${turn.id}`, turn.question, 'sending'), {
      id: `local-${turn.id}-answer`,
      role: 'assistant',
      content: turn.frozen ?? turn.stream.text,
      sources: [],
      status: stopped ? 'stopped' : 'running',
      phase: turn.stream.phase,
      tool: turn.stream.tool,
    });
  }
  if (failure) {
    out.push(user('failed-question', failure.question, 'failed'), {
      id: 'failed-answer',
      role: 'assistant',
      content: '',
      sources: [],
      status: 'failed',
      errorCode: failure.code,
      question: failure.question,
    });
  }
  return out;
}

/** Ferramentas com texto próprio no indicador de fase. */
const TOOL_LABELS = [
  'search_knowledge',
  'get_plan_and_usage',
  'get_channels_status',
  'get_templates_status',
  'get_scheduler_status',
  'get_recent_broadcast_failures',
  'get_recent_automation_failures',
  'get_flow_status',
] as const;

export type PhaseKey =
  | 'thinking'
  | 'retrieving'
  | 'answering'
  | 'tool'
  | `tools.${(typeof TOOL_LABELS)[number]}`;

/** Chave em `Assistant.phase.*`. Sem evento (resposta JSON) = "Pensando". */
export function phaseKey(
  phase: AssistantStreamPhase | null | undefined,
  tool: string | null | undefined
): PhaseKey {
  if (phase === 'tool') {
    const known = TOOL_LABELS.find((name) => name === tool);
    return known ? `tools.${known}` : 'tool';
  }
  return phase ?? 'thinking';
}
