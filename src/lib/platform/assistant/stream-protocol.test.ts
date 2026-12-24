import { describe, expect, it } from 'vitest';

import {
  ASSISTANT_STREAM_INITIAL,
  acceptsAssistantStream,
  applyAssistantStreamEvent,
  createAssistantStreamParser,
  encodeAssistantStreamEvent,
  type AssistantStreamDone,
  type AssistantStreamEvent,
} from './stream-protocol';

const DONE: AssistantStreamDone = {
  type: 'done',
  thread_id: 't1',
  message: {
    id: 'm1',
    role: 'assistant',
    content: 'Linha 1\nLinha "2" é ação ✅',
    sources: [{ title: 'Guia' }],
    actions: [],
  },
  escalated: false,
  quota: { used: 3, limit: null },
  replaced: true,
};
const EVENTS: AssistantStreamEvent[] = [
  { type: 'start', turn_id: 'x' },
  { type: 'status', phase: 'retrieving' },
  { type: 'status', phase: 'tool', tool: 'search_knowledge' },
  { type: 'text', delta: 'a\n\nb: data: {"x":1}' },
  { type: 'reset' },
  { type: 'text', delta: 'ção' },
  DONE,
  { type: 'error', code: 'provider_failed' },
];
const wire = EVENTS.map(encodeAssistantStreamEvent).join('');

describe('ida e volta', () => {
  it('cada evento é uma linha `data:` seguida de linha vazia', () => {
    for (const e of EVENTS) {
      expect(encodeAssistantStreamEvent(e)).toMatch(/^data: [^\n]+\n\n$/);
    }
  });

  it.each([1, 2, 7, 64, 100_000])('pedaços de %i bytes', (size) => {
    const bytes = new TextEncoder().encode(wire);
    const decoder = new TextDecoder();
    const parser = createAssistantStreamParser();
    const out: AssistantStreamEvent[] = [];
    for (let i = 0; i < bytes.length; i += size) {
      out.push(
        ...parser.push(
          decoder.decode(bytes.slice(i, i + size), { stream: true })
        )
      );
    }
    expect(out).toEqual(EVENTS);
  });
});

describe('o que o cliente ignora', () => {
  it('evento desconhecido, JSON quebrado, comentário e campos inválidos', () => {
    const parser = createAssistantStreamParser();
    const out = parser.push(
      [
        ': batimento',
        'event: x',
        'data: {quebrado',
        'data: null',
        'data: {"type":"futuro","a":1}',
        'data: {"type":"text"}',
        'data: {"type":"status","phase":"outra"}',
        'data: {"type":"done","thread_id":"t"}',
        'data: {"type":"reset"}',
        '',
      ].join('\n')
    );
    expect(out).toEqual([{ type: 'reset' }]);
  });

  it('evento cortado no fim não sai', () => {
    expect(
      createAssistantStreamParser().push('data: {"type":"reset"}')
    ).toEqual([]);
  });

  it('código de erro desconhecido vira `error`', () => {
    expect(
      createAssistantStreamParser().push('data: {"type":"error","code":"z"}\n')
    ).toEqual([{ type: 'error', code: 'error' }]);
  });
});

describe('estado da tela', () => {
  const play = (events: AssistantStreamEvent[]) =>
    events.reduce(applyAssistantStreamEvent, ASSISTANT_STREAM_INITIAL);

  it('`done` sempre substitui o texto mostrado', () => {
    const s = play([{ type: 'text', delta: 'provisório' }, DONE]);
    expect(s.text).toBe(DONE.message.content);
    expect(s).toMatchObject({ phase: null, done: DONE, error: null });
  });

  it('`reset` limpa e o texto recomeça', () => {
    expect(
      play([
        { type: 'text', delta: 'vou ver' },
        { type: 'reset' },
        { type: 'text', delta: 'pronto' },
      ]).text
    ).toBe('pronto');
  });

  it('ordem inválida não quebra: nada muda depois de `done` ou `error`', () => {
    const s = play([
      DONE,
      { type: 'text', delta: 'atrasado' },
      { type: 'reset' },
      { type: 'error', code: 'error' },
      { type: 'start', turn_id: 'y' },
    ]);
    expect(s.text).toBe(DONE.message.content);
    expect(s.error).toBeNull();
    expect(play([{ type: 'error', code: 'unavailable' }, DONE])).toMatchObject({
      error: 'unavailable',
      done: null,
    });
  });
});

describe('acceptsAssistantStream', () => {
  it('só o tipo explícito pede stream', () => {
    for (const a of [
      'text/event-stream',
      'application/json, Text/Event-Stream;q=0.9',
    ]) {
      expect(acceptsAssistantStream(a)).toBe(true);
    }
    for (const a of [null, '', '*/*', 'text/*', 'application/json']) {
      expect(acceptsAssistantStream(a)).toBe(false);
    }
  });
});
