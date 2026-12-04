import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  canonicalJson,
  IDEMPOTENT_REPLAY_HEADER,
  readIdempotencyKey,
  requestFingerprint,
  withIdempotency,
} from './idempotency';
import { ApiError, badRequest } from './respond';

// ------------------------------------------------------------------
// In-memory stand-in for the three RPCs of migration 109, with the same
// outcomes (claimed / replay / mismatch / in_progress) and the same
// claim-token rule. Each RPC is atomic (runs synchronously after one
// await), like a single-statement transaction on the real table — which
// is what makes the concurrency tests meaningful. The SQL itself is
// exercised by scripts/verify-109-api-idempotency-keys.sql.
// ------------------------------------------------------------------
interface Row {
  hash: string;
  status: 'in_progress' | 'completed';
  token: string;
  lockedUntil: number;
  responseStatus: number | null;
  responseBody: unknown;
}

function fakeStore() {
  const rows = new Map<string, Row>();
  let now = 1_000_000;
  const id = (k: string, key: string) => `${k}|${key}`;

  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    await Promise.resolve(); // let concurrent callers interleave
    const k = id(args.p_api_key_id as string, args.p_key as string);
    const row = rows.get(k);
    if (fn === 'api_idempotency_claim') {
      const token = randomUUID();
      const lease = (args.p_lease_seconds as number) * 1000;
      const claimed = {
        outcome: 'claimed',
        claim_token: token,
        response_status: null,
        response_body: null,
      };
      const none = {
        claim_token: null,
        response_status: null,
        response_body: null,
      };
      if (!row) {
        rows.set(k, {
          hash: args.p_request_hash as string,
          status: 'in_progress',
          token,
          lockedUntil: now + lease,
          responseStatus: null,
          responseBody: null,
        });
        return { data: [claimed], error: null };
      }
      if (row.hash !== args.p_request_hash) {
        return { data: [{ outcome: 'mismatch', ...none }], error: null };
      }
      if (row.status === 'completed') {
        return {
          data: [
            {
              outcome: 'replay',
              claim_token: null,
              response_status: row.responseStatus,
              response_body: row.responseBody,
            },
          ],
          error: null,
        };
      }
      if (row.lockedUntil <= now) {
        row.token = token;
        row.lockedUntil = now + lease;
        return { data: [claimed], error: null };
      }
      return { data: [{ outcome: 'in_progress', ...none }], error: null };
    }
    if (fn === 'api_idempotency_complete') {
      if (
        row &&
        row.status === 'in_progress' &&
        row.token === args.p_claim_token
      ) {
        row.status = 'completed';
        row.responseStatus = args.p_response_status as number;
        row.responseBody = args.p_response_body;
        return { data: true, error: null };
      }
      return { data: false, error: null };
    }
    if (fn === 'api_idempotency_release') {
      if (
        row &&
        row.status === 'in_progress' &&
        row.token === args.p_claim_token
      ) {
        rows.delete(k);
        return { data: true, error: null };
      }
      return { data: false, error: null };
    }
    throw new Error(`unexpected rpc ${fn}`);
  });

  const ctx = {
    keyId: 'key-1',
    supabase: { rpc } as unknown as SupabaseClient,
  };
  return {
    ctx,
    rpc,
    rows,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

const URL_BASE = 'https://crm.example.com/api/v1/broadcasts';

function post(
  body: unknown,
  opts: { key?: string | null; path?: string; query?: string } = {}
) {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (opts.key !== null) headers.set('Idempotency-Key', opts.key ?? 'k-1');
  return new Request(`${opts.path ?? URL_BASE}${opts.query ?? ''}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

function created(id: string) {
  return vi.fn(async () =>
    NextResponse.json({ data: { id } }, { status: 201 })
  );
}

afterEach(() => vi.restoreAllMocks());

describe('withIdempotency — replay', () => {
  it('same key + same body: second call replays, handler runs once', async () => {
    const { ctx } = fakeStore();
    const handler = created('b-1');

    const first = await withIdempotency(
      ctx,
      post({ name: 'x' }),
      { name: 'x' },
      handler
    );
    const second = await withIdempotency(
      ctx,
      post({ name: 'x' }),
      { name: 'x' },
      handler
    );

    expect(handler).toHaveBeenCalledTimes(1);
    expect(first.status).toBe(201);
    expect(first.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBeNull();
    expect(second.status).toBe(201);
    expect(second.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe('true');
    expect(await second.json()).toEqual({ data: { id: 'b-1' } });
  });

  it('key order in the body does not matter', async () => {
    const { ctx } = fakeStore();
    const handler = created('b-1');
    await withIdempotency(ctx, post({}), { a: 1, b: { c: 2, d: 3 } }, handler);
    const again = await withIdempotency(
      ctx,
      post({}),
      { b: { d: 3, c: 2 }, a: 1 },
      handler
    );
    expect(handler).toHaveBeenCalledTimes(1);
    expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe('true');
  });

  it('the key is scoped to the API key', async () => {
    const a = fakeStore();
    const handler = created('b-1');
    await withIdempotency(a.ctx, post({}), {}, handler);
    const otherKey = { ...a.ctx, keyId: 'key-2' };
    await withIdempotency(otherKey, post({}), {}, handler);
    expect(handler).toHaveBeenCalledTimes(2);
  });
});

describe('withIdempotency — different request with the same key', () => {
  it('different body → 422 idempotency_key_reused, handler not run', async () => {
    const { ctx } = fakeStore();
    const handler = created('b-1');
    await withIdempotency(ctx, post({}), { name: 'x' }, handler);
    const err = await withIdempotency(
      ctx,
      post({}),
      { name: 'y' },
      handler
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'idempotency_key_reused', status: 422 });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('same body on another path → 422 (send vs schedule)', async () => {
    const { ctx } = fakeStore();
    const handler = created('b-1');
    await withIdempotency(
      ctx,
      post({}, { path: `${URL_BASE}/b-1/send` }),
      {},
      handler
    );
    await expect(
      withIdempotency(
        ctx,
        post({}, { path: `${URL_BASE}/b-1/schedule` }),
        {},
        handler
      )
    ).rejects.toMatchObject({ code: 'idempotency_key_reused' });
  });

  it('different body while the first is still running → 422, not 409', async () => {
    const { ctx } = fakeStore();
    let release!: () => void;
    const slow = vi.fn(
      () =>
        new Promise<NextResponse>((resolve) => {
          release = () =>
            resolve(NextResponse.json({ data: {} }, { status: 201 }));
        })
    );
    const first = withIdempotency(ctx, post({}), { n: 1 }, slow);
    await vi.waitFor(() => expect(slow).toHaveBeenCalled());
    await expect(
      withIdempotency(ctx, post({}), { n: 2 }, created('x'))
    ).rejects.toMatchObject({ code: 'idempotency_key_reused' });
    release();
    await first;
  });
});

describe('withIdempotency — concurrent repetition', () => {
  it('two simultaneous calls: handler runs once, the other gets 409 in progress', async () => {
    const { ctx } = fakeStore();
    let release!: () => void;
    const handler = vi.fn(
      () =>
        new Promise<NextResponse>((resolve) => {
          release = () =>
            resolve(
              NextResponse.json({ data: { id: 'b-1' } }, { status: 201 })
            );
        })
    );

    const results = await Promise.allSettled([
      withIdempotency(ctx, post({}), { n: 1 }, handler),
      (async () => {
        await vi.waitFor(() => expect(handler).toHaveBeenCalled());
        return withIdempotency(ctx, post({}), { n: 1 }, handler);
      })(),
      (async () => {
        await vi.waitFor(() => expect(handler).toHaveBeenCalled());
        release();
      })(),
    ]);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(results[0]).toMatchObject({ status: 'fulfilled' });
    const second = results[1];
    expect(second.status).toBe('rejected');
    const reason = (second as PromiseRejectedResult).reason as ApiError;
    expect(reason.code).toBe('idempotency_key_in_progress');
    expect(reason.status).toBe(409);
    expect(reason.headers?.['Retry-After']).toBe('1');
  });

  it('a burst of 10 identical calls runs the handler exactly once', async () => {
    const { ctx } = fakeStore();
    const handler = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return NextResponse.json({ data: { id: 'b-1' } }, { status: 201 });
    });
    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        withIdempotency(ctx, post({}), { n: 1 }, handler)
      )
    );
    expect(handler).toHaveBeenCalledTimes(1);
    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
    const inProgress = outcomes.filter(
      (o) =>
        o.status === 'rejected' &&
        (o.reason as ApiError).code === 'idempotency_key_in_progress'
    );
    expect(fulfilled).toHaveLength(1);
    expect(inProgress).toHaveLength(9);

    // After it finishes, a retry replays instead of running again.
    const later = await withIdempotency(ctx, post({}), { n: 1 }, handler);
    expect(later.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe('true');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('a claim whose lease expired (process died) is taken over; the late finisher does not overwrite', async () => {
    const store = fakeStore();
    let releaseFirst!: () => void;
    const first = withIdempotency(
      store.ctx,
      post({}),
      {},
      () =>
        new Promise<NextResponse>((resolve) => {
          releaseFirst = () =>
            resolve(
              NextResponse.json({ data: { id: 'old' } }, { status: 201 })
            );
        }),
      { leaseSeconds: 1 }
    );
    await vi.waitFor(() => expect(releaseFirst).toBeDefined());
    store.advance(2_000);

    const second = await withIdempotency(
      store.ctx,
      post({}),
      {},
      created('new')
    );
    expect(await second.json()).toEqual({ data: { id: 'new' } });

    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    releaseFirst();
    await first;
    expect(spy).toHaveBeenCalled(); // complete refused: claim lost

    const replay = await withIdempotency(store.ctx, post({}), {}, created('x'));
    expect(await replay.json()).toEqual({ data: { id: 'new' } });
  });
});

describe('withIdempotency — what is recorded', () => {
  it('4xx releases the key: a retry with the same key runs again', async () => {
    const { ctx, rows } = fakeStore();
    const handler = vi
      .fn()
      .mockResolvedValueOnce(
        NextResponse.json(
          { error: { code: 'quota_exceeded', message: 'q' } },
          { status: 409 }
        )
      )
      .mockResolvedValueOnce(
        NextResponse.json({ data: { id: 'b-1' } }, { status: 201 })
      );

    expect((await withIdempotency(ctx, post({}), {}, handler)).status).toBe(
      409
    );
    expect(rows.size).toBe(0);
    expect((await withIdempotency(ctx, post({}), {}, handler)).status).toBe(
      201
    );
    expect(handler).toHaveBeenCalledTimes(2);
  });

  it('a thrown 4xx ApiError becomes the envelope and also releases', async () => {
    const { ctx, rows } = fakeStore();
    const res = await withIdempotency(ctx, post({}), {}, async () => {
      throw badRequest('nope');
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: 'bad_request', message: 'nope' },
    });
    expect(rows.size).toBe(0);
  });

  it('5xx (or an unexpected throw) is recorded and replayed: no second broadcast', async () => {
    const { ctx } = fakeStore();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = vi.fn(async () => {
      throw new Error('fan-out crashed after the insert');
    });
    const first = await withIdempotency(ctx, post({}), {}, handler);
    expect(first.status).toBe(500);
    const again = await withIdempotency(ctx, post({}), {}, handler);
    expect(again.status).toBe(500);
    expect(again.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe('true');
    expect(await again.json()).toEqual({
      error: { code: 'internal', message: 'Internal server error' },
    });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('503 (a guard that could not decide, before any write) releases the key', async () => {
    const { ctx, rows } = fakeStore();
    const handler = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError('internal', 'Could not verify the account plan.', 503)
      )
      .mockResolvedValueOnce(
        NextResponse.json({ data: { id: 'b-1' } }, { status: 201 })
      );
    expect((await withIdempotency(ctx, post({}), {}, handler)).status).toBe(
      503
    );
    expect(rows.size).toBe(0);
    expect((await withIdempotency(ctx, post({}), {}, handler)).status).toBe(
      201
    );
  });
});

describe('requestFingerprint — dry_run', () => {
  it('dry_run=false, dry_run=0 and no dry_run are the same real request', () => {
    const plain = requestFingerprint(post({}), { n: 1 });
    expect(
      requestFingerprint(post({}, { query: '?dry_run=false' }), { n: 1 })
    ).toBe(plain);
    expect(
      requestFingerprint(post({}, { query: '?dry_run=0' }), { n: 1 })
    ).toBe(plain);
  });
});

describe('withIdempotency — bypass and failures', () => {
  it('no header → handler runs, store untouched', async () => {
    const { ctx, rpc } = fakeStore();
    const handler = created('b-1');
    await withIdempotency(ctx, post({}, { key: null }), {}, handler);
    await withIdempotency(ctx, post({}, { key: null }), {}, handler);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('dry run never claims: the same key works for the real call afterwards', async () => {
    const { ctx, rpc } = fakeStore();
    const dry = vi.fn(async () =>
      NextResponse.json({ data: { dry_run: true } })
    );
    await withIdempotency(
      ctx,
      post({}, { query: '?dry_run=true' }),
      { n: 1 },
      dry
    );
    expect(rpc).not.toHaveBeenCalled();
    const real = await withIdempotency(ctx, post({}), { n: 1 }, created('b-1'));
    expect(real.status).toBe(201);
  });

  it('malformed header → 400 before anything runs', async () => {
    const { ctx } = fakeStore();
    const handler = created('b-1');
    await expect(
      withIdempotency(ctx, post({}, { key: 'x'.repeat(256) }), {}, handler)
    ).rejects.toMatchObject({ code: 'bad_request', status: 400 });
    expect(handler).not.toHaveBeenCalled();
  });

  it('store unreachable → 503, handler NOT run (fail-closed)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const rpc = vi
      .fn()
      .mockResolvedValue({ data: null, error: { code: '08006' } });
    const ctx = {
      keyId: 'key-1',
      supabase: { rpc } as unknown as SupabaseClient,
    };
    const handler = created('b-1');
    await expect(
      withIdempotency(ctx, post({}), {}, handler)
    ).rejects.toMatchObject({
      code: 'internal',
      status: 503,
    });
    expect(handler).not.toHaveBeenCalled();
  });

  it('passes the API key id, the header and a sha256 hex hash to the claim', async () => {
    const { ctx, rpc } = fakeStore();
    await withIdempotency(
      ctx,
      post({}, { key: 'abc-123' }),
      { n: 1 },
      created('b')
    );
    expect(rpc).toHaveBeenCalledWith(
      'api_idempotency_claim',
      expect.objectContaining({
        p_api_key_id: 'key-1',
        p_key: 'abc-123',
        p_request_hash: expect.stringMatching(/^[0-9a-f]{64}$/),
        p_lease_seconds: 300,
      })
    );
  });
});

describe('readIdempotencyKey', () => {
  const withKey = (v: string) =>
    new Request(URL_BASE, {
      method: 'POST',
      headers: { 'Idempotency-Key': v },
    });

  it('absent → null', () => {
    expect(
      readIdempotencyKey(new Request(URL_BASE, { method: 'POST' }))
    ).toBeNull();
  });

  it('accepts UUIDs and other visible ASCII, trimmed', () => {
    const uuid = randomUUID();
    expect(readIdempotencyKey(withKey(uuid))).toBe(uuid);
    expect(readIdempotencyKey(withKey('  mcp:abc_123.x  '))).toBe(
      'mcp:abc_123.x'
    );
    expect(readIdempotencyKey(withKey('k'.repeat(255)))).toHaveLength(255);
  });

  it.each([['   '], ['k'.repeat(256)], ['has space'], ['acentuação']])(
    'rejects %j with 400',
    (v) => {
      expect(() => readIdempotencyKey(withKey(v))).toThrow(ApiError);
    }
  );
});

describe('requestFingerprint / canonicalJson', () => {
  it('sorts object keys at every level and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 1, c: 2 }, 3] })).toBe(
      '{"a":[{"c":2,"d":1},3],"b":1}'
    );
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });

  it('changes with method, path, query and body; not with query order', () => {
    const base = requestFingerprint(post({}, { query: '?a=1&b=2' }), { x: 1 });
    expect(requestFingerprint(post({}, { query: '?b=2&a=1' }), { x: 1 })).toBe(
      base
    );
    expect(requestFingerprint(post({}, { query: '?a=1' }), { x: 1 })).not.toBe(
      base
    );
    expect(
      requestFingerprint(post({}, { query: '?a=1&b=2' }), { x: 2 })
    ).not.toBe(base);
    expect(
      requestFingerprint(
        post({}, { path: `${URL_BASE}/x`, query: '?a=1&b=2' }),
        { x: 1 }
      )
    ).not.toBe(base);
    const put = new Request(`${URL_BASE}?a=1&b=2`, { method: 'PUT' });
    expect(requestFingerprint(put, { x: 1 })).not.toBe(base);
  });
});

describe('canonicalJson — __proto__ key (SPEC 090 F8)', () => {
  it('keeps a "__proto__" key, so two different bodies never share a fingerprint', () => {
    const a = JSON.parse('{"name":"x","__proto__":{"a":1}}');
    const b = JSON.parse('{"name":"x","__proto__":{"a":2}}');
    expect(canonicalJson(a)).not.toBe(canonicalJson(b));
    expect(canonicalJson(a)).toBe('{"__proto__":{"a":1},"name":"x"}');
  });
});
