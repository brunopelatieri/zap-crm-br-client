import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { generateReply, providerStreams, type GenerateArgs } from './generate';
import {
  loadStream,
  streamFixtureResponse,
} from './providers/openrouter-stream-fixtures';
import type { AgentTool, ToolContext } from './tools/types';
import type { AiConfig } from './types';

// SPEC 093 E-4: the whole engine over the real captures of the F0.

const MODEL = 'deepseek-v4.1-flash';
const stream = (scenario: string) =>
  streamFixtureResponse(loadStream(MODEL, scenario));

const CONFIG = {
  provider: 'openrouter',
  model: 'deepseek/deepseek-v4.1-flash',
  apiKey: 'sk-or-test',
  providerOptions: { denyDataCollection: true },
} as unknown as AiConfig;

const handler = vi.fn(async () => ({
  ok: true as const,
  data: { results: [] },
}));
const SEARCH = {
  key: 'search_knowledge',
  risk: 'read',
  description: 'Search',
  parameters: { type: 'object', properties: {} },
  parse: (value: unknown) => ({ ok: true, value }),
  handler,
} as unknown as AgentTool;

const ARGS: GenerateArgs = {
  config: CONFIG,
  systemPrompt: 'Be brief.',
  messages: [{ role: 'user', content: 'Oi' }],
  tools: [SEARCH],
  toolContext: { dryRun: false, turnState: {} } as unknown as ToolContext,
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  handler.mockClear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it('only the OpenRouter adapter streams', () => {
  expect(providerStreams('openrouter')).toBe(true);
  expect(providerStreams('openai')).toBe(false);
  expect(providerStreams('anthropic')).toBe(false);
});

describe('generateReply with onDelta', () => {
  it('reports steps, text and tools in order, and the result is the last step', async () => {
    fetchMock
      .mockResolvedValueOnce(stream('texto-e-ferramenta'))
      .mockResolvedValueOnce(stream('pos-ferramenta'));
    const log: string[] = [];
    const out = await generateReply({
      ...ARGS,
      onDelta: (t) => {
        if (log.at(-1)?.startsWith('text:')) log[log.length - 1] += t;
        else log.push(`text:${t}`);
      },
      onProgress: {
        onStep: (n) => log.push(`step:${n}`),
        onToolCall: (n) => log.push(`tool:${n}`),
      },
    });
    expect(log.map((l) => l.split(':')[0])).toEqual([
      'step',
      'text',
      'tool',
      'step',
      'text',
    ]);
    expect(log[2]).toBe('tool:search_knowledge');
    expect(log[4]).toBe(`text:${out.text}`);
    expect(out.steps).toBe(2);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('gives exactly the result of the turn without onDelta', async () => {
    const strip = (r: Awaited<ReturnType<typeof generateReply>>) => ({
      ...r,
      toolCalls: r.toolCalls?.map((c) => ({ ...c, durationMs: 0 })),
    });
    const both = () =>
      fetchMock
        .mockResolvedValueOnce(stream('ferramenta'))
        .mockResolvedValueOnce(stream('pos-ferramenta'));
    both();
    const streamed = strip(await generateReply({ ...ARGS, onDelta: () => {} }));

    // The same two answers as plain JSON.
    const { readOpenRouterStream } =
      await import('./providers/openrouter-stream');
    for (const s of ['ferramenta', 'pos-ferramenta']) {
      const whole = await readOpenRouterStream(stream(s), () => {});
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(whole)));
    }
    expect(strip(await generateReply(ARGS))).toEqual(streamed);
  });

  it('an observer that throws does not break the turn', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(stream('texto'));
    const boom = () => {
      throw new Error('boom');
    };
    const out = await generateReply({
      ...ARGS,
      onDelta: boom,
      onProgress: { onStep: boom, onToolCall: boom },
    });
    expect(out.text).toMatch(/equipe/i);
    spy.mockRestore();
  });

  it('the name of a tool that was not offered is not reported', async () => {
    fetchMock
      .mockResolvedValueOnce(stream('ferramenta'))
      .mockResolvedValueOnce(stream('pos-ferramenta'));
    const names: string[] = [];
    await generateReply({
      ...ARGS,
      tools: [{ ...SEARCH, key: 'get_channels_status' } as AgentTool],
      onDelta: () => {},
      onProgress: { onToolCall: (n) => names.push(n) },
    });
    expect(names).toEqual([]);
  });

  it('without tools the text also streams', async () => {
    fetchMock.mockResolvedValueOnce(stream('texto'));
    const parts: string[] = [];
    const out = await generateReply({
      ...ARGS,
      tools: undefined,
      toolContext: null,
      onDelta: (t) => parts.push(t),
    });
    expect(parts.join('')).toBe(out.text);
  });
});
