import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  encodeAssistantStreamEvent,
  type AssistantStreamDone,
  type AssistantStreamEvent,
} from '@/lib/platform/assistant/stream-protocol';
import { AssistantRequestError, streamAssistantMessage } from './use-assistant';

const DONE = {
  type: 'done',
  thread_id: 't1',
  message: {
    id: 'm1',
    role: 'assistant',
    content: 'olá',
    sources: [{ n: 1, title: 'G', section: null, document_id: null }],
    actions: [],
  },
  escalated: false,
  quota: { used: 2, limit: 100 },
  replaced: false,
} as unknown as AssistantStreamDone;

/** O corpo em pedaços cortados no meio, como na rede. */
function streamResponse(text: string, size = 7): Response {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= bytes.length) return c.close();
      c.enqueue(bytes.slice(at, at + size));
      at += size;
    },
  });
  return new Response(body, {
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

const stub = (res: Response) => {
  const fetchMock = vi.fn(async () => res);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const collect = async (
  context: Parameters<typeof streamAssistantMessage>[3] = {
    screen: null,
    acceptsActions: false,
  }
) => {
  const events: AssistantStreamEvent[] = [];
  await streamAssistantMessage(null, 'oi', (e) => events.push(e), context);
  return events;
};

afterEach(() => vi.unstubAllGlobals());

describe('streamAssistantMessage', () => {
  it('a tela e os botões só vão no corpo quando há', async () => {
    const bodyOf = (mock: ReturnType<typeof stub>) => {
      const [, init] = mock.mock.calls[0] as unknown as [string, RequestInit];
      return JSON.parse(String(init.body));
    };
    const json = () => new Response(JSON.stringify(DONE));
    const plain = stub(json());
    await collect();
    expect(bodyOf(plain)).toEqual({ thread_id: null, message: 'oi' });

    const screen = { module: 'shell', route: '/plan' } as const;
    const full = stub(json());
    await collect({ screen, acceptsActions: true });
    expect(bodyOf(full)).toEqual({
      thread_id: null,
      message: 'oi',
      screen,
      accepts_actions: true,
    });
  });

  it('pede stream e entrega os eventos, inclusive acentos partidos', async () => {
    const fetchMock = stub(
      streamResponse(
        [
          { type: 'start', turn_id: 'x' },
          { type: 'text', delta: 'olá ação' },
          DONE,
        ]
          .map((e) => encodeAssistantStreamEvent(e as AssistantStreamEvent))
          .join(''),
        3
      )
    );
    const events = await collect();
    expect(events.map((e) => e.type)).toEqual(['start', 'text', 'done']);
    expect(events[1]).toEqual({ type: 'text', delta: 'olá ação' });
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect((init.headers as Record<string, string>).Accept).toBe(
      'text/event-stream'
    );
  });

  it('evento desconhecido é ignorado', async () => {
    stub(
      streamResponse(
        `data: {"type":"novidade"}\n\n${encodeAssistantStreamEvent(DONE)}`
      )
    );
    expect((await collect()).map((e) => e.type)).toEqual(['done']);
  });

  it('resposta JSON vira um done, com as fontes inteiras', async () => {
    const json: Record<string, unknown> = { ...DONE };
    delete json.type;
    delete json.replaced;
    stub(Response.json(json));
    const [event] = await collect();
    expect(event.type).toBe('done');
    expect(event.type === 'done' && event.message.sources[0]).toMatchObject({
      n: 1,
      title: 'G',
    });
  });

  it('JSON cortado no meio é conexão perdida: o turno pode ter sido gravado', async () => {
    stub(
      new Response('{"thread_id":', {
        headers: { 'content-type': 'application/json' },
      })
    );
    await expect(collect()).rejects.toMatchObject({ code: 'connection_lost' });
  });

  it('recusa antes do provedor lança o código da rota', async () => {
    stub(Response.json({ code: 'quota_exceeded' }, { status: 429 }));
    await expect(collect()).rejects.toEqual(
      new AssistantRequestError('quota_exceeded')
    );
  });

  it('stream que acaba sem done nem error é conexão perdida', async () => {
    stub(
      streamResponse(
        encodeAssistantStreamEvent({ type: 'text', delta: 'meio' })
      )
    );
    await expect(collect()).rejects.toMatchObject({ code: 'connection_lost' });
  });
});
