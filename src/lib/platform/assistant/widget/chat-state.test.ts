import { describe, expect, it } from 'vitest';

import type {
  AssistantStreamDone,
  AssistantStreamEvent,
} from '../stream-protocol';
import {
  CHAT_INITIAL,
  canRetry,
  chatReducer,
  phaseKey,
  viewMessages,
  type ChatAction,
  type ChatState,
} from './chat-state';

const run = (...actions: ChatAction[]): ChatState =>
  actions.reduce(chatReducer, CHAT_INITIAL);

const send: ChatAction = { type: 'send', turnId: 1, question: 'como conecto?' };
const event = (e: AssistantStreamEvent): ChatAction => ({
  type: 'event',
  turnId: 1,
  event: e,
});
const delta = (text: string) => event({ type: 'text', delta: text });
const done = (
  content: string,
  extra: Partial<AssistantStreamDone> = {}
): AssistantStreamDone => ({
  type: 'done',
  thread_id: 't1',
  message: {
    id: 'm1',
    role: 'assistant',
    content,
    sources: [{ title: 'Canais' }],
    actions: [],
  },
  escalated: false,
  quota: { used: 1, limit: 10 },
  replaced: false,
  ...extra,
});

const answerOf = (s: ChatState) => viewMessages(s).at(-1)!;

describe('chatReducer: stream', () => {
  it('desenha o texto aos poucos', () => {
    const s = run(send, delta('um '), delta('dois'));
    expect(answerOf(s)).toMatchObject({
      status: 'running',
      content: 'um dois',
    });
    expect(viewMessages(s)[0]).toMatchObject({
      role: 'user',
      content: 'como conecto?',
      status: 'sending',
    });
  });

  it('reset limpa o texto provisório', () => {
    const s = run(send, delta('vou ver'), event({ type: 'reset' }));
    expect(answerOf(s).content).toBe('');
  });

  it('done é a verdade: o texto gravado substitui o desenhado', () => {
    const s = run(
      send,
      delta('parcial'),
      event(done('gravado', { escalated: true }))
    );
    expect(s.turn).toBeNull();
    expect(s.threadId).toBe('t1');
    expect(s.escalated).toBe(true);
    expect(viewMessages(s).map((m) => m.content)).toEqual([
      'como conecto?',
      'gravado',
    ]);
    expect(answerOf(s).sources).toHaveLength(1);
    expect(s.answered?.content).toBe('gravado');
  });

  it('error guarda a pergunta para tentar de novo', () => {
    const s = run(
      send,
      delta('parcial'),
      event({ type: 'error', code: 'provider_failed' })
    );
    expect(s.failure).toEqual({
      question: 'como conecto?',
      code: 'provider_failed',
    });
    expect(viewMessages(s).map((m) => m.status)).toEqual(['failed', 'failed']);
    expect(answerOf(s).content).toBe('');
    // O botão fica no cartão da resposta: é de lá que a pergunta sai.
    expect(answerOf(s).question).toBe('como conecto?');
  });

  it('enviar de novo tira a falha da tela', () => {
    const s = run(
      send,
      { type: 'failed', turnId: 1, code: 'rate_limited' },
      { type: 'send', turnId: 2, question: 'de novo' }
    );
    expect(s.failure).toBeNull();
    expect(viewMessages(s)).toHaveLength(2);
  });

  it('um segundo envio não atropela o que está em andamento', () => {
    const s = run(send, { type: 'send', turnId: 2, question: 'outra' });
    expect(s.turn?.id).toBe(1);
  });

  it('evento de outro turno é ignorado', () => {
    const s = run(send, {
      type: 'event',
      turnId: 99,
      event: { type: 'text', delta: 'x' },
    });
    expect(answerOf(s).content).toBe('');
  });
});

describe('chatReducer: parar (E-6)', () => {
  it('congela o desenho; a resposta inteira aparece só quando pedida', () => {
    let s = run(send, delta('um '), { type: 'stop' }, delta('dois'));
    expect(answerOf(s)).toMatchObject({ status: 'stopped', content: 'um ' });
    // O turno continua em andamento: nada de outro envio.
    expect(s.turn).not.toBeNull();

    s = chatReducer(s, event(done('um dois três')));
    expect(answerOf(s)).toMatchObject({
      status: 'stopped',
      content: 'um ',
      held: true,
      sources: [],
    });

    s = chatReducer(s, { type: 'reveal', messageId: 'm1' });
    expect(answerOf(s)).toMatchObject({
      status: 'done',
      content: 'um dois três',
    });
    expect(answerOf(s).sources).toHaveLength(1);
  });

  it('se o servidor trocou o texto, o gravado vale na hora', () => {
    const s = run(
      send,
      delta('texto que saiu\n'),
      { type: 'stop' },
      event(done('Não encontrei isso nos guias.', { replaced: true }))
    );
    expect(answerOf(s)).toMatchObject({
      status: 'done',
      content: 'Não encontrei isso nos guias.',
    });
  });

  it('parou antes de qualquer texto (resposta em JSON): fica guardada', () => {
    const s = run(send, { type: 'stop' }, event(done('inteira')));
    expect(answerOf(s)).toMatchObject({ content: '', held: true });
  });
});

describe('chatReducer: carga', () => {
  const loading: ChatAction = { type: 'loading', load: 1 };
  const loaded = (load: number): ChatAction => ({
    type: 'loaded',
    load,
    thread: { id: 't9', status: 'escalated' },
    messages: [
      { id: 'a', role: 'user', content: 'oi' },
      {
        id: 'b',
        role: 'assistant',
        content: 'olá [1]',
        sources: [{ n: 1, title: 'G', section: 'S', document_id: null }],
      },
    ],
  });

  it('lê o fio gravado, com as fontes no formato novo', () => {
    const s = run(loading, loaded(1));
    expect(s.loading).toBe(false);
    expect(s.threadId).toBe('t9');
    expect(s.escalated).toBe(true);
    expect(s.messages[1].sources[0]).toMatchObject({ n: 1, section: 'S' });
  });

  it('carga atrasada não sobrescreve o que a pessoa enviou', () => {
    const s = run(loading, send, loaded(1));
    expect(s.turn).not.toBeNull();
    expect(s.messages).toEqual([]);
  });

  it('só a última carga pedida vale', () => {
    const s = run(loading, { type: 'loading', load: 2 }, loaded(1));
    expect(s.loading).toBe(true);
    expect(s.messages).toEqual([]);
  });

  it('reler a conversa aberta não apaga a tela; ao chegar, tira a falha', () => {
    const antes = run(send, {
      type: 'failed',
      turnId: 1,
      code: 'connection_lost',
    });
    const lendo = chatReducer(antes, { type: 'loading', load: 3, keep: true });
    expect(lendo.failure).toEqual(antes.failure);
    expect(lendo.loading).toBe(false);
    const lida = chatReducer(lendo, {
      type: 'loaded',
      load: 3,
      thread: { id: 't1', status: 'open' },
      messages: [],
    });
    expect(lida.failure).toBeNull();
    expect(lida.threadId).toBe('t1');
  });

  it('clear começa uma conversa nova', () => {
    const s = run(loading, loaded(1), { type: 'clear' });
    expect(s.messages).toEqual([]);
    expect(s.threadId).toBeNull();
  });
});

describe('canRetry e phaseKey', () => {
  it('só repete o que repetir resolve', () => {
    expect(canRetry('provider_failed')).toBe(true);
    expect(canRetry('quota_exceeded')).toBe(false);
    expect(canRetry('thread_full')).toBe(false);
    // Pode ter sido gravado: repetir cobraria duas vezes.
    expect(canRetry('connection_lost')).toBe(false);
  });

  it('traduz a fase; ferramenta desconhecida vira texto genérico', () => {
    expect(phaseKey(null, null)).toBe('thinking');
    expect(phaseKey('retrieving', null)).toBe('retrieving');
    expect(phaseKey('tool', 'search_knowledge')).toBe('tools.search_knowledge');
    expect(phaseKey('tool', 'get_flow_status')).toBe('tools.get_flow_status');
    expect(phaseKey('tool', 'unknown')).toBe('tool');
  });
});

describe('chatReducer: voto', () => {
  const load: ChatAction[] = [
    { type: 'loading', load: 1 },
    {
      type: 'loaded',
      load: 1,
      thread: { id: 't1', status: 'open' },
      messages: [
        {
          id: 'm1',
          role: 'assistant',
          content: 'oi',
          feedback: { rating: 'up', reason: null, comment: null },
        },
      ],
    },
  ];

  it('o voto gravado volta ao reabrir a conversa', () => {
    expect(answerOf(run(...load)).feedback).toMatchObject({ rating: 'up' });
  });

  it('troca e retira', () => {
    const down = { rating: 'down', reason: 'wrong', comment: null } as const;
    const s = run(...load, { type: 'vote', messageId: 'm1', vote: down });
    expect(answerOf(s).feedback).toEqual(down);
    const t = chatReducer(s, { type: 'vote', messageId: 'm1', vote: null });
    expect(answerOf(t).feedback).toBeUndefined();
  });

  it('voto de mensagem que não está na tela não muda nada', () => {
    const s = run(...load);
    expect(
      chatReducer(s, { type: 'vote', messageId: 'outra', vote: null })
    ).toBe(s);
  });

  it('some com a conversa', () => {
    expect(run(...load, { type: 'clear' }).messages).toEqual([]);
  });
});

describe('botões de ação', () => {
  const plan = { id: 'act_1', name: 'navigate', args: { to: 'plan' } } as const;
  const withPlan = () => {
    const d = done('Veja o plano.');
    return { ...d, message: { ...d.message, actions: [plan] } };
  };

  it('vêm no done e na conversa relida; fora do catálogo somem', () => {
    expect(answerOf(run(send, event(withPlan()))).actions).toEqual([plan]);
    const loaded = run(
      { type: 'loading', load: 1 },
      {
        type: 'loaded',
        load: 1,
        thread: { id: 't1', status: 'open' },
        messages: [
          {
            id: 'm1',
            role: 'assistant',
            content: 'a',
            actions: [
              { id: 'act_1', name: 'navigate', args: { to: 'sumiu' } },
              { ...plan, id: 'act_2', href: 'https://evil.example' },
            ],
          },
          { id: 'm2', role: 'assistant', content: 'b' },
        ],
      }
    );
    const [first, second] = viewMessages(loaded);
    expect(first.actions).toEqual([{ ...plan, id: 'act_2' }]);
    expect(second.actions).toBeUndefined();
  });

  it('resposta parada só mostra os botões depois de aberta inteira', () => {
    const stopped = run(
      send,
      delta('Veja'),
      { type: 'stop' },
      event(withPlan())
    );
    expect(answerOf(stopped).actions).toBeUndefined();
    const full = chatReducer(stopped, { type: 'reveal', messageId: 'm1' });
    expect(answerOf(full).actions).toEqual([plan]);
  });
});
