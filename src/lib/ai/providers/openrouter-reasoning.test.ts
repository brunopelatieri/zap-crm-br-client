import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AiError } from '../types';
import { generateOpenRouter } from './openrouter';
import { fixtureResponse } from './openrouter-fixtures';

// SPEC 091 F3: `providerOptions.disableReasoning` (platform assistant only).
// Separate file so the existing adapter tests stay untouched.

const ARGS = {
  apiKey: 'sk-or-test',
  model: 'anthropic/claude-haiku-5.5',
  systemPrompt: 'Be brief.',
  messages: [{ role: 'user' as const, content: 'Oi' }],
  timeoutMs: 5000,
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function bodyOf(call: number): Record<string, unknown> {
  return JSON.parse(fetchMock.mock.calls[call][1].body as string);
}

function errorResponse(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: { message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('generateOpenRouter — disableReasoning', () => {
  it('sends reasoning.enabled=false next to the data-collection filter', async () => {
    fetchMock.mockResolvedValue(fixtureResponse('chat-completion.json'));
    await generateOpenRouter({
      ...ARGS,
      providerOptions: { denyDataCollection: true, disableReasoning: true },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodyOf(0).reasoning).toEqual({ enabled: false });
    expect(bodyOf(0).provider).toEqual({ data_collection: 'deny' });
  });

  it('retries once without reasoning when the model requires it (400 naming reasoning)', async () => {
    fetchMock
      .mockResolvedValueOnce(
        errorResponse(400, 'Reasoning is mandatory for this endpoint')
      )
      .mockResolvedValueOnce(fixtureResponse('chat-completion.json'));
    const out = await generateOpenRouter({
      ...ARGS,
      providerOptions: { denyDataCollection: true, disableReasoning: true },
    });
    expect(out.text.length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodyOf(0).reasoning).toEqual({ enabled: false });
    expect(bodyOf(1)).not.toHaveProperty('reasoning');
    // The privacy filter survives the retry.
    expect(bodyOf(1).provider).toEqual({ data_collection: 'deny' });
  });

  it('does not retry another 400', async () => {
    fetchMock.mockResolvedValue(errorResponse(400, 'Invalid model'));
    await expect(
      generateOpenRouter({
        ...ARGS,
        providerOptions: { denyDataCollection: false, disableReasoning: true },
      })
    ).rejects.toBeInstanceOf(AiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries at most once', async () => {
    fetchMock.mockResolvedValue(
      errorResponse(400, 'reasoning cannot be disabled')
    );
    await expect(
      generateOpenRouter({
        ...ARGS,
        providerOptions: { denyDataCollection: false, disableReasoning: true },
      })
    ).rejects.toBeInstanceOf(AiError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('without the option, a 400 about reasoning is not retried and nothing is sent', async () => {
    fetchMock.mockResolvedValue(errorResponse(400, 'reasoning error'));
    await expect(generateOpenRouter(ARGS)).rejects.toBeInstanceOf(AiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(bodyOf(0)).not.toHaveProperty('reasoning');
  });
});
