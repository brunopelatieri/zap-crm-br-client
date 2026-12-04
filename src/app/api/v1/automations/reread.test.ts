import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 Q-22, end to end with the REAL `withIdempotency`: the create
// commits, the re-read fails. Before Q-22 that answered 500 and recorded
// it for 24 h, so the retry with the same key got 500 for an automation
// that exists. Now: 201 with `{ id }`, recorded; the retry replays it and
// nothing is written twice. Mocked: the key lookup, the budget, the
// activity writer, the channel-types lookup and `getAutomation` (to fail
// on demand). The idempotency RPCs of migration 109 are an in-memory
// stand-in (same outcomes as `idempotency.test.ts`).

const A = 'aaaaaaaa-0000-4000-8000-000000000001';

const h = vi.hoisted(() => ({
  db: null as unknown,
  failReread: false,
}));

vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: async () => ({
    supabase: h.db,
    accountId: 'aaaaaaaa-0000-4000-8000-000000000001',
    keyId: 'key-1',
    keyName: 'Zapier',
    scopes: ['automations:write'],
  }),
}));

vi.mock('@/lib/api/v1/config-write-limit', () => ({
  requireConfigWriteBudget: vi.fn(),
}));

vi.mock('@/lib/activity/record', () => ({
  recordActivity: vi.fn(async () => {}),
}));

vi.mock('@/lib/channels/account-channel-types', () => ({
  loadAccountChannelTypes: vi.fn(async () => ['whatsapp_cloud']),
}));

vi.mock('@/lib/automations/service', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('@/lib/automations/service')>();
  return {
    ...real,
    getAutomation: (...a: Parameters<typeof real.getAutomation>) =>
      h.failReread
        ? Promise.reject(new Error('connection reset'))
        : real.getAutomation(...a),
  };
});

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { IDEMPOTENT_REPLAY_HEADER } from '@/lib/api/v1/idempotency';

import * as list from './route';

/** The three RPCs of migration 109, in memory, one key at a time. */
function idempotencyRpcs() {
  const rows = new Map<
    string,
    { hash: string; token: string; status?: number; body?: unknown }
  >();
  let seq = 0;
  const none = {
    claim_token: null,
    response_status: null,
    response_body: null,
  };
  return {
    rows,
    rpc: {
      api_idempotency_claim: (args: Record<string, unknown>) => {
        const k = `${args.p_api_key_id}|${args.p_key}`;
        const row = rows.get(k);
        if (!row) {
          const token = `t${++seq}`;
          rows.set(k, { hash: args.p_request_hash as string, token });
          return {
            data: [{ outcome: 'claimed', ...none, claim_token: token }],
            error: null,
          };
        }
        if (row.hash !== args.p_request_hash) {
          return { data: [{ outcome: 'mismatch', ...none }], error: null };
        }
        if (row.status === undefined) {
          return { data: [{ outcome: 'in_progress', ...none }], error: null };
        }
        return {
          data: [
            {
              outcome: 'replay',
              claim_token: null,
              response_status: row.status,
              response_body: row.body,
            },
          ],
          error: null,
        };
      },
      api_idempotency_complete: (args: Record<string, unknown>) => {
        const row = rows.get(`${args.p_api_key_id}|${args.p_key}`);
        if (!row || row.token !== args.p_claim_token) {
          return { data: false, error: null };
        }
        row.status = args.p_response_status as number;
        row.body = args.p_response_body;
        return { data: true, error: null };
      },
      api_idempotency_release: (args: Record<string, unknown>) => {
        const k = `${args.p_api_key_id}|${args.p_key}`;
        if (rows.get(k)?.token === args.p_claim_token) rows.delete(k);
        return { data: true, error: null };
      },
    },
  };
}

function seed(): Record<string, Row[]> {
  return {
    accounts: [{ id: A, owner_user_id: 'owner-a' }],
    automations: [],
    automation_steps: [],
    channels: [],
  };
}

// No steps: the step tree is not what Q-22 is about, and how steps are
// written belongs to the automations service's own tests.
const BODY = {
  name: 'Boas-vindas',
  trigger_type: 'new_message_received',
};

function post(key: string) {
  return new Request('https://crm.example.com/api/v1/automations', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(BODY),
  });
}

beforeEach(() => {
  h.failReread = false;
});

describe('Q-22: write committed, re-read failed', () => {
  it('answers 201 { id }, records it, and the retry replays it without writing again', async () => {
    const store = idempotencyRpcs();
    const fake = fakeDb(seed(), { rpc: store.rpc });
    h.db = fake.db;
    h.failReread = true;

    const first = await list.POST(post('k-1'));
    expect(first.status).toBe(201);
    const id = fake.tables.automations[0]?.id;
    expect(id).toBeTruthy();
    expect(await first.json()).toEqual({ data: { id } });
    expect(store.rows.get('key-1|k-1')?.status).toBe(201);

    // The re-read works again; the retry still must not run the write.
    h.failReread = false;
    const retry = await list.POST(post('k-1'));
    expect(retry.status).toBe(201);
    expect(retry.headers.get(IDEMPOTENT_REPLAY_HEADER)).toBe('true');
    expect(await retry.json()).toEqual({ data: { id } });
    expect(fake.tables.automations).toHaveLength(1);
    expect(
      fake.writes.filter((w) => w.table === 'automations' && w.op === 'insert')
    ).toHaveLength(1);
  });

  it('when the re-read works, the answer is the full automation', async () => {
    const store = idempotencyRpcs();
    const fake = fakeDb(seed(), { rpc: store.rpc });
    h.db = fake.db;

    const res = await list.POST(post('k-2'));
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data).toMatchObject({
      name: 'Boas-vindas',
      is_active: false,
      steps: [],
    });
  });
});
