import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiError, type ProviderResult } from '../types';
import { generateOpenRouter } from './openrouter';
import { isEventStream, readOpenRouterStream } from './openrouter-stream';
import {
  STREAM_MODELS,
  chunkedResponse,
  loadStream,
  streamFixtureResponse,
} from './openrouter-stream-fixtures';

const ARGS = {
  apiKey: 'sk-or-test',
  model: 'deepseek/deepseek-v4.1-flash',
  systemPrompt: 'Be brief.',
  messages: [{ role: 'user' as const, content: 'Oi' }],
  timeoutMs: 5000,
};

const enc = (s: string) => new TextEncoder().encode(s);

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const sentBody = (i = 0) =>
  JSON.parse(fetchMock.mock.calls[i][1].body as string) as Record<
    string,
    unknown
  >;

async function rejection(p: Promise<unknown>): Promise<AiError> {
  try {
    await p;
  } catch (err) {
    expect(err).toBeInstanceOf(AiError);
    return err as AiError;
  }
  throw new Error('expected a rejection');
}

/** Run one captured scenario through the adapter. */
async function run(
  model: string,
  scenario: string
): Promise<{ out: ProviderResult; deltas: string[] }> {
  fetchMock.mockResolvedValue(
    streamFixtureResponse(loadStream(model, scenario))
  );
  const deltas: string[] = [];
  const out = await generateOpenRouter({
    ...ARGS,
    onDelta: (t) => deltas.push(t),
  });
  return { out, deltas };
}

describe.each(STREAM_MODELS)('real captures (%s)', (model) => {
  it.each(['texto', 'texto-usage-include', 'texto-stream-options'])(
    '%s: the fragments join into the answer, with usage and cost',
    async (scenario) => {
      const { out, deltas } = await run(model, scenario);
      expect(deltas.length).toBeGreaterThan(1);
      expect(deltas.every((d) => d.length > 0)).toBe(true);
      expect(out.text).toBe(deltas.join(''));
      expect(out.text).toMatch(/equipe/i);
      // Accents survive a character cut between two network chunks.
      expect(out.text).not.toContain('\uFFFD');
      expect(out.finishReason).toBe('stop');
      expect(out.toolCalls).toEqual([]);
      expect(out.usage!.totalTokens).toBe(
        out.usage!.promptTokens + out.usage!.completionTokens
      );
      expect(out.usage!.costUsd).toBeGreaterThan(0);
    }
  );

  it('ferramenta: one call, arguments joined from the pieces', async () => {
    const { out } = await run(model, 'ferramenta');
    expect(out.finishReason).toBe('tool_calls');
    expect(out.toolCalls).toHaveLength(1);
    expect(out.toolCalls![0].name).toBe('search_knowledge');
    expect(out.toolCalls![0].id).not.toBe('');
    expect(JSON.parse(out.toolCalls![0].arguments)).toEqual({
      query: expect.stringMatching(/template rejeitado/i),
    });
    expect(out.usage).not.toBeNull();
  });

  it('texto-e-ferramenta: text first, then the call, in the same step', async () => {
    const { out, deltas } = await run(model, 'texto-e-ferramenta');
    expect(deltas.join('')).toBe(out.text);
    expect(out.text.trim()).not.toBe('');
    expect(out.toolCalls).toHaveLength(1);
    expect(JSON.parse(out.toolCalls![0].arguments)).toHaveProperty('query');
  });

  it('pos-ferramenta: the final answer after the tool result', async () => {
    const { out } = await run(model, 'pos-ferramenta');
    expect(out.toolCalls).toEqual([]);
    expect(out.text).toMatch(/reenviar/i);
  });

  it('the result does not depend on where the network cuts the bytes', async () => {
    const f = loadStream(model, 'texto-e-ferramenta');
    const results: unknown[] = [];
    for (const size of [1, 7, 64, f.bytes.length]) {
      const sizes = Array(Math.ceil(f.bytes.length / size)).fill(size);
      results.push(
        await readOpenRouterStream(
          chunkedResponse(f.bytes, { sizes }),
          () => {}
        )
      );
    }
    for (const r of results) expect(r).toEqual(results[0]);
  });

  it('same result as the non-streaming path for the same answer', async () => {
    for (const scenario of ['texto', 'ferramenta', 'texto-e-ferramenta']) {
      const f = loadStream(model, scenario);
      const { out } = await run(model, scenario);
      // The assembled object IS a non-streaming response body.
      const whole = await readOpenRouterStream(
        streamFixtureResponse(f),
        () => {}
      );
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify(whole), {
          headers: { 'content-type': 'application/json' },
        })
      );
      expect(await generateOpenRouter(ARGS)).toEqual(out);
    }
  });

  it('erro-modelo-invalido: a 400 in JSON before the stream, account id never kept', async () => {
    const f = loadStream(model, 'erro-modelo-invalido');
    fetchMock.mockResolvedValue(streamFixtureResponse(f));
    const deltas: string[] = [];
    const err = await rejection(
      generateOpenRouter({ ...ARGS, onDelta: (t) => deltas.push(t) })
    );
    expect(err.code).toBe('provider_error');
    expect(err.upstreamStatus).toBe(400);
    expect(err.message).toContain('not a valid model ID');
    expect(err.message).not.toContain('user_');
    expect(deltas).toEqual([]);
  });
});

describe('request', () => {
  it('asks for the stream only with onDelta, and nothing else changes', async () => {
    const f = loadStream(STREAM_MODELS[0], 'texto');
    fetchMock.mockImplementation(async () => streamFixtureResponse(f));
    await generateOpenRouter({ ...ARGS, onDelta: () => {} });
    const streamed = sentBody();
    expect(streamed.stream).toBe(true);

    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'oi' }, finish_reason: 'stop' }],
        })
      )
    );
    await generateOpenRouter(ARGS);
    const plain = sentBody(1);
    expect(plain).not.toHaveProperty('stream');
    delete streamed.stream;
    expect(streamed).toEqual(plain);
  });

  it('a 200 that is not an event stream is read as today, without fragments', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'oi' }, finish_reason: 'stop' }],
        }),
        { headers: { 'content-type': 'application/json' } }
      )
    );
    const deltas: string[] = [];
    const out = await generateOpenRouter({
      ...ARGS,
      onDelta: (t) => deltas.push(t),
    });
    expect(out.text).toBe('oi');
    expect(deltas).toEqual([]);
  });

  it('isEventStream reads only the media type', () => {
    const res = (ct: string) =>
      new Response('', { headers: { 'content-type': ct } });
    expect(isEventStream(res('text/event-stream'))).toBe(true);
    expect(isEventStream(res('Text/Event-Stream; charset=utf-8'))).toBe(true);
    expect(isEventStream(res('application/json'))).toBe(false);
  });
});

describe('a cut stream is a failure, never a shorter answer', () => {
  const capture = loadStream(STREAM_MODELS[0], 'texto');

  it('connection closed in the middle of the real capture', async () => {
    const half = capture.bytes.slice(0, Math.floor(capture.bytes.length / 2));
    // Cut at the end of an event, so what arrived is all readable.
    const end = new TextDecoder().decode(half).lastIndexOf('\n\n') + 2;
    const err = await rejection(
      readOpenRouterStream(chunkedResponse(half.slice(0, end)), () => {})
    );
    expect(err.code).toBe('network_error');
  });

  it('read rejected by the deadline = timeout; by the network = network_error', async () => {
    const some = capture.bytes.slice(0, 900);
    const late = await rejection(
      readOpenRouterStream(
        chunkedResponse(some, {
          failWith: new DOMException('late', 'TimeoutError'),
        }),
        () => {}
      )
    );
    expect(late.code).toBe('timeout');
    const dropped = await rejection(
      readOpenRouterStream(
        chunkedResponse(some, { failWith: new TypeError('terminated') }),
        () => {}
      )
    );
    expect(dropped.code).toBe('network_error');
  });
});

// F0 §4.3: none of this was ever captured. The payloads below are written
// from the OpenRouter documentation and prove only that we handle what the
// documentation describes.
describe('documentation only (never captured)', () => {
  const sse = (...events: unknown[]) =>
    chunkedResponse(
      enc(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''))
    );
  const text = (content: string, finish_reason: string | null = null) => ({
    choices: [{ index: 0, delta: { content }, finish_reason }],
  });

  it('error in the middle: typed by its code, links dropped, no account id', async () => {
    const err = await rejection(
      readOpenRouterStream(
        sse(text('Abra '), {
          error: {
            code: 429,
            message: 'Rate limited, see https://openrouter.ai/settings/user_1',
          },
          choices: [{ delta: { content: '' }, finish_reason: 'error' }],
          user_id: 'user_1',
        }),
        () => {}
      )
    );
    expect(err.code).toBe('rate_limited');
    expect(err.message).not.toContain('user_1');
  });

  it('error with a text code, and finish_reason "error" alone', async () => {
    for (const events of [
      [{ error: { code: 'server_error', message: 'x' } }],
      [text('Abra '), text('', 'error')],
    ]) {
      const err = await rejection(
        readOpenRouterStream(sse(...events), () => {})
      );
      expect(err.code).toBe('provider_error');
    }
  });

  it('comment lines and CRLF are ignored', async () => {
    const body = [
      ': OPENROUTER PROCESSING',
      '',
      `data: ${JSON.stringify(text('oi', 'stop'))}`,
      '',
      ': OPENROUTER PROCESSING',
      '',
      'data: [DONE]',
      '',
      '',
    ].join('\r\n');
    const out = await readOpenRouterStream(
      chunkedResponse(enc(body)),
      () => {}
    );
    expect(out.choices[0].message.content).toBe('oi');
  });

  it('cut by the output limit: with text it is the answer, without it the same error as today', async () => {
    fetchMock.mockResolvedValue(sse(text('meia respo'), text('', 'length')));
    const out = await generateOpenRouter({ ...ARGS, onDelta: () => {} });
    expect(out).toMatchObject({ text: 'meia respo', finishReason: 'length' });
    fetchMock.mockResolvedValue(sse(text('', 'length')));
    const err = await rejection(
      generateOpenRouter({ ...ARGS, onDelta: () => {} })
    );
    expect(err.code).toBe('output_truncated');
  });

  it('two tools in one step, pieces interleaved by index', async () => {
    const piece = (tool_calls: unknown[], finish: string | null = null) => ({
      choices: [
        { delta: { content: null, tool_calls }, finish_reason: finish },
      ],
    });
    fetchMock.mockResolvedValue(
      sse(
        piece([
          { index: 0, id: 'a', function: { name: 'one', arguments: '' } },
        ]),
        piece([
          { index: 1, id: 'b', function: { name: 'two', arguments: '{"x"' } },
        ]),
        piece([{ index: 0, function: { arguments: '{}' } }]),
        piece([{ index: 1, function: { arguments: ':1}' } }], 'tool_calls')
      )
    );
    const out = await generateOpenRouter({ ...ARGS, onDelta: () => {} });
    expect(out.toolCalls).toEqual([
      { id: 'a', name: 'one', arguments: '{}' },
      { id: 'b', name: 'two', arguments: '{"x":1}' },
    ]);
  });

  it('an unreadable event is an error, not lost text', async () => {
    const err = await rejection(
      readOpenRouterStream(
        chunkedResponse(enc('data: {"choices":[\n\ndata: [DONE]\n\n')),
        () => {}
      )
    );
    expect(err.code).toBe('provider_error');
  });
});
