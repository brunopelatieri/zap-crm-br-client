import { describe, expect, it, vi } from 'vitest';
import { parseRetryAfter, WacrmApiError, WacrmClient } from './client.js';

const ok = () =>
  new Response(JSON.stringify({ data: { id: 'x' } }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

/** What undici's fetch throws when the connection fails. */
const networkError = (code: string) =>
  Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error(`connect ${code}`), { code }),
  });

function makeClient(fetchImpl: (...args: unknown[]) => Promise<Response>) {
  const fetchMock = vi.fn(fetchImpl);
  let n = 0;
  const client = new WacrmClient(
    { baseUrl: 'https://crm.test', apiKey: 'k' },
    {
      fetch: fetchMock as unknown as typeof fetch,
      retryDelayMs: 0,
      newIdempotencyKey: () => `key-${++n}`,
    }
  );
  const keys = () =>
    fetchMock.mock.calls.map(
      (call) =>
        ((call[1] as RequestInit).headers as Record<string, string>)[
          'Idempotency-Key'
        ]
    );
  return { client, fetchMock, keys };
}

describe('Idempotency-Key (M-11)', () => {
  it('is sent on writes, one new key per call', async () => {
    const { client, keys } = makeClient(async () => ok());
    await client.createContact({ phone: '+5511999990000' });
    await client.updateContact('c1', { name: 'Ana' });
    await client.sendMessage({ to: '+5511999990000', text: 'oi' });
    await client.sendBroadcast({ name: 'b' });
    expect(keys()).toEqual(['key-1', 'key-2', 'key-3', 'key-4']);
  });

  it('is not sent on reads', async () => {
    const { client, keys } = makeClient(async () => ok());
    await client.me();
    await client.getContact('c1');
    await client.listContacts({});
    expect(keys()).toEqual([undefined, undefined, undefined]);
  });

  it('uses a random UUID by default', async () => {
    const fetchMock = vi.fn(async () => ok());
    const client = new WacrmClient(
      { baseUrl: 'https://crm.test', apiKey: 'k' },
      { fetch: fetchMock as unknown as typeof fetch }
    );
    await client.createContact({ phone: '+5511999990000' });
    const init = (fetchMock.mock.calls[0] as unknown as [URL, RequestInit])[1];
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
  });

  it('reuses the same key when the same call is retried', async () => {
    let attempt = 0;
    const { client, fetchMock, keys } = makeClient(async () => {
      attempt++;
      if (attempt < 3) throw networkError('ECONNREFUSED');
      return ok();
    });
    await client.sendBroadcast({ name: 'b' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(keys()).toEqual(['key-1', 'key-1', 'key-1']);
  });

  it('gives up after maxRetries and reports a network error', async () => {
    const { client, fetchMock } = makeClient(async () => {
      throw networkError('ENOTFOUND');
    });
    await expect(client.createContact({})).rejects.toMatchObject({
      status: 0,
      code: 'network_error',
      message: expect.stringContaining('after 3 attempts'),
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});

const jsonError = (
  status: number,
  code: string,
  headers: Record<string, string> = {}
) =>
  new Response(JSON.stringify({ error: { code, message: code } }), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

/** A fetch that never answers on its own: only the signal ends it. */
const hangUntilAborted = (_url: unknown, init?: unknown) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = (init as RequestInit).signal!;
    signal.addEventListener('abort', () => reject(signal.reason), {
      once: true,
    });
  });

function retryClient(
  responses: Array<Response | Error | 'hang'>,
  config: { timeoutMs?: number } = {}
) {
  let i = 0;
  const fetchMock = vi.fn(async (url: unknown, init?: unknown) => {
    const next = responses[Math.min(i++, responses.length - 1)];
    if (next === 'hang') return hangUntilAborted(url, init);
    if (next instanceof Error) throw next;
    return next.clone();
  });
  const sleeps: number[] = [];
  let n = 0;
  const client = new WacrmClient(
    { baseUrl: 'https://crm.test', apiKey: 'k', ...config },
    {
      fetch: fetchMock as unknown as typeof fetch,
      retryDelayMs: 100,
      newIdempotencyKey: () => `key-${++n}`,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    }
  );
  const keys = () =>
    fetchMock.mock.calls.map(
      (call) =>
        ((call[1] as RequestInit).headers as Record<string, string>)[
          'Idempotency-Key'
        ]
    );
  return { client, fetchMock, sleeps, keys };
}

describe('timeout (AbortSignal.timeout)', () => {
  it('passes a signal on every attempt and cuts a call that hangs', async () => {
    const { client, fetchMock } = retryClient(['hang'], { timeoutMs: 20 });
    await expect(client.getContact('c1')).rejects.toMatchObject({
      status: 0,
      code: 'timeout',
      message: expect.stringContaining('after 3 attempts'),
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const call of fetchMock.mock.calls) {
      expect((call[1] as RequestInit).signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('retries a timed-out write with the same key and says it may have landed', async () => {
    const { client, fetchMock, keys } = retryClient(['hang', ok()], {
      timeoutMs: 20,
    });
    await expect(client.createContact({ phone: '+55' })).resolves.toEqual({
      data: { id: 'x' },
      meta: undefined,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(keys()).toEqual(['key-1', 'key-1']);

    const never = retryClient(['hang'], { timeoutMs: 20 });
    await expect(never.client.updateContact('c1', {})).rejects.toMatchObject({
      code: 'timeout',
      message: expect.stringContaining('may already have taken effect'),
    });
  });

  it('uses the configured timeout, raised for routes the server lets run longer', async () => {
    const { client, fetchMock } = retryClient([ok()], { timeoutMs: 5_000 });
    const spy = vi.spyOn(AbortSignal, 'timeout');
    try {
      await client.getContact('c1');
      await client.sendBroadcastDraft('b1', {});
      await client.testAgent({ message: 'oi' });
    } finally {
      expect(spy.mock.calls.map((c) => c[0])).toEqual([5_000, 310_000, 70_000]);
      spy.mockRestore();
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('defaults to 30 s', async () => {
    const { client } = retryClient([ok()]);
    const spy = vi.spyOn(AbortSignal, 'timeout');
    try {
      await client.me();
      expect(spy).toHaveBeenCalledWith(30_000);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('retries', () => {
  it.each([502, 503, 504])(
    'repeats %i with backoff and the same key',
    async (status) => {
      const { client, fetchMock, sleeps, keys } = retryClient([
        jsonError(status, 'internal'),
        jsonError(status, 'internal'),
        ok(),
      ]);
      await client.createForm({ name: 'f' });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(sleeps).toEqual([100, 200]);
      expect(keys()).toEqual(['key-1', 'key-1', 'key-1']);
    }
  );

  it('repeats a network failure, even one that may have reached the server', async () => {
    const { client, fetchMock, keys } = retryClient([
      networkError('ECONNRESET'),
      ok(),
    ]);
    await client.sendBroadcast({ name: 'b' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(keys()).toEqual(['key-1', 'key-1']);
  });

  it('honours Retry-After on 429 (seconds or HTTP date)', async () => {
    const { client, sleeps } = retryClient([
      jsonError(429, 'rate_limited', { 'Retry-After': '2' }),
      ok(),
    ]);
    await client.listContacts({});
    expect(sleeps).toEqual([2_000]);

    const date = new Date(Date.now() + 3_000).toUTCString();
    expect(parseRetryAfter(date)).toBeGreaterThan(1_000);
    expect(parseRetryAfter(date)).toBeLessThanOrEqual(3_000);
    expect(parseRetryAfter('soon')).toBeNull();
    expect(parseRetryAfter(null)).toBeNull();
  });

  it('surfaces a 429 whose Retry-After is too long instead of sleeping', async () => {
    const { client, fetchMock, sleeps } = retryClient([
      jsonError(429, 'rate_limited', { 'Retry-After': '60' }),
    ]);
    await expect(client.listContacts({})).rejects.toMatchObject({
      status: 429,
      message: expect.stringContaining('retry after 60s'),
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([]);
  });

  it('waits on 409 idempotency_key_in_progress, then gets the replay', async () => {
    const { client, fetchMock, sleeps, keys } = retryClient([
      jsonError(409, 'idempotency_key_in_progress', { 'Retry-After': '1' }),
      ok(),
    ]);
    await client.scheduleBroadcast('b1', { scheduled_at: 'x' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleeps).toEqual([1_000]);
    expect(keys()).toEqual(['key-1', 'key-1']);
  });

  it('does not repeat any other 409', async () => {
    const { client, fetchMock } = retryClient([
      jsonError(409, 'quota_exceeded'),
    ]);
    await expect(client.createForm({})).rejects.toMatchObject({
      status: 409,
      code: 'quota_exceeded',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, 'bad_request'],
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [422, 'validation_failed'],
    [500, 'internal'],
  ])('never repeats %i', async (status, code) => {
    const { client, fetchMock } = retryClient([jsonError(status, code)]);
    await expect(client.createFlow({})).rejects.toMatchObject({
      status,
      code,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const get = retryClient([jsonError(status, code)]);
    await expect(get.client.getFlow('f1')).rejects.toMatchObject({ status });
    expect(get.fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caps the backoff and the number of attempts', async () => {
    const fetchMock = vi.fn(async () => jsonError(503, 'internal'));
    const sleeps: number[] = [];
    const client = new WacrmClient(
      { baseUrl: 'https://crm.test', apiKey: 'k' },
      {
        fetch: fetchMock as unknown as typeof fetch,
        retryDelayMs: 2_000,
        maxRetries: 4,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      }
    );
    await expect(client.getContact('c1')).rejects.toMatchObject({
      status: 503,
    });
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(sleeps).toEqual([2_000, 4_000, 5_000, 5_000]);
  });

  it('notes that an earlier attempt may have landed when a repeated write fails', async () => {
    const { client } = retryClient([
      jsonError(504, 'internal'),
      jsonError(404, 'not_found'),
    ]);
    await expect(client.deleteContact('c1')).rejects.toMatchObject({
      status: 404,
      message: expect.stringContaining('may already have taken effect'),
    });
  });

  it('send_message repeats with the same key: POST /messages dedupes (Q-27)', async () => {
    for (const failure of [
      'hang' as const,
      networkError('ECONNRESET'),
      jsonError(504, 'internal'),
    ]) {
      const { client, fetchMock, keys } = retryClient([failure, ok()], {
        timeoutMs: 20,
      });
      await client.sendMessage({ to: '+55', text: 'oi' });
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(new Set(keys()).size).toBe(1);
    }
    // A replayed answer (the server kept it) is final: not asked again.
    const replayed = retryClient([
      jsonError(502, 'meta_error', { 'Idempotent-Replayed': 'true' }),
      ok(),
    ]);
    await expect(
      replayed.client.sendMessage({ to: '+55', text: 'oi' })
    ).rejects.toMatchObject({ status: 502 });
    expect(replayed.fetchMock).toHaveBeenCalledTimes(1);
    // A 500 may have sent: never repeated.
    const { client, fetchMock } = retryClient([jsonError(500, 'internal')]);
    await expect(
      client.sendMessage({ to: '+55', text: 'oi' })
    ).rejects.toMatchObject({ status: 500 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never repeats a write the server does not dedupe', async () => {
    for (const call of [
      (c: WacrmClient) => c.createFormLink('f1', {}),
      (c: WacrmClient) => c.restorePromptVersion('v1'),
      (c: WacrmClient) => c.testAgent({ message: 'oi' }),
    ]) {
      const { client, fetchMock } = retryClient([jsonError(503, 'internal')]);
      await expect(call(client)).rejects.toMatchObject({ status: 503 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it('never repeats a POST that goes out without an Idempotency-Key', async () => {
    // Every write method gets a key; a generator that yields none stands
    // in for a write sent without one.
    const fetchMock = vi.fn(async () => jsonError(503, 'internal'));
    const client = new WacrmClient(
      { baseUrl: 'https://crm.test', apiKey: 'k' },
      {
        fetch: fetchMock as unknown as typeof fetch,
        retryDelayMs: 0,
        newIdempotencyKey: () => '',
      }
    );
    await expect(client.createContact({})).rejects.toMatchObject({
      status: 503,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('error details reach the model (SPEC 090 F8)', () => {
  it('keeps error.details and handle() shows them', async () => {
    const { handle } = await import('./tools/shared.js');
    const issues = [{ path: 'steps[0].tag_id', message: 'tag_id is required' }];
    const fetchMock = async () =>
      new Response(
        JSON.stringify({
          error: {
            code: 'validation_failed',
            message: 'Cannot keep automation active with invalid configuration',
            details: { issues },
          },
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } }
      );
    const api = new WacrmClient(
      { baseUrl: 'https://crm.test', apiKey: 'k' },
      { fetch: fetchMock as unknown as typeof fetch }
    );
    const err = await api.getContact('c1').catch((e: unknown) => e);
    expect((err as { details?: unknown }).details).toEqual({ issues });
    const result = await handle(async () => {
      await api.getContact('c1');
      return { content: [] };
    })({});
    const text = (result.content?.[0] as { text: string }).text;
    expect(text).toContain('[validation_failed]');
    expect(text).toContain('steps[0].tag_id');
    expect(text).toContain('tag_id is required');
  });
});

describe('review fixes', () => {
  it('a write that may not be repeated still is when it provably never left', async () => {
    const { client, fetchMock } = retryClient([
      networkError('ECONNREFUSED'),
      networkError('EAI_AGAIN'),
      ok(),
    ]);
    await client.createFormLink('f1', {});
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('an ambiguous network failure on a write warns that it may have landed', async () => {
    const { client } = retryClient([networkError('ECONNRESET')]);
    await expect(client.createFormLink('f1', {})).rejects.toMatchObject({
      code: 'network_error',
      message: expect.stringContaining('may still have taken effect'),
    });
    const notSent = retryClient([networkError('ENOTFOUND')]);
    const err = (await notSent.client
      .createFormLink('f1', {})
      .catch((e: unknown) => e)) as WacrmApiError;
    expect(err.message).not.toContain('may still have taken effect');
  });

  it('delete_form_responses with all=true is never repeated; with ids it is', async () => {
    const all = retryClient([jsonError(504, 'internal')]);
    await expect(
      all.client.deleteFormResponses('f1', { all: true })
    ).rejects.toMatchObject({ status: 504 });
    expect(all.fetchMock).toHaveBeenCalledTimes(1);
    const ids = retryClient([jsonError(504, 'internal'), ok()]);
    await ids.client.deleteFormResponses('f1', { ids: ['r1'] });
    expect(ids.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows an HTTP-date Retry-After in seconds', async () => {
    const date = new Date(Date.now() + 60_000).toUTCString();
    const { client } = retryClient([
      jsonError(429, 'rate_limited', { 'Retry-After': date }),
    ]);
    const err = (await client
      .listContacts({})
      .catch((e: unknown) => e)) as WacrmApiError;
    expect(err.message).toMatch(/\(retry after (59|60)s\)/);
  });
});
