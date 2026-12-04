import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 F5 §8: the v1 automation routes end to end against an
// in-memory database with TWO accounts and the real service, context and
// adapters. Mocked: the key lookup (it returns the service-role client),
// the budget and idempotency wrappers (spied, to see who calls them), the
// activity writer and the channel-types lookup (the fake has no `.neq`).

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const AUTO_A = 'aaaaaaaa-1111-4000-8000-000000000001';
const AUTO_B = 'bbbbbbbb-1111-4000-8000-000000000002';
const TAG_A = 'aaaaaaaa-2222-4000-8000-000000000001';
const TAG_B = 'bbbbbbbb-2222-4000-8000-000000000002';
const PIPE_A = 'aaaaaaaa-3333-4000-8000-000000000001';
const STAGE_A = 'aaaaaaaa-4444-4000-8000-000000000001';
const PIPE_B = 'bbbbbbbb-3333-4000-8000-000000000002';
const STAGE_B = 'bbbbbbbb-4444-4000-8000-000000000002';
const CH_A = 'aaaaaaaa-5555-4000-8000-000000000001';

const h = vi.hoisted(() => ({
  db: null as unknown,
  scopeError: null as unknown,
}));

const requireApiKey = vi.fn(async (_req: Request, scope: string) => {
  if (h.scopeError) throw h.scopeError;
  return {
    supabase: h.db,
    accountId: 'aaaaaaaa-0000-4000-8000-000000000001',
    keyId: 'key-1',
    keyName: 'Zapier',
    scopes: [scope],
  };
});
vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: (...a: [Request, string]) => requireApiKey(...a),
}));

const requireConfigWriteBudget = vi.fn();
vi.mock('@/lib/api/v1/config-write-limit', () => ({
  requireConfigWriteBudget: (...a: unknown[]) => requireConfigWriteBudget(...a),
}));

const withIdempotency = vi.fn(
  (_k: unknown, _r: unknown, _b: unknown, handler: () => Promise<Response>) =>
    handler()
);
vi.mock('@/lib/api/v1/idempotency', () => ({
  withIdempotency: (...a: Parameters<typeof withIdempotency>) =>
    withIdempotency(...a),
}));

const recordActivity = vi.fn<(...args: unknown[]) => Promise<void>>(
  async () => {}
);
vi.mock('@/lib/activity/record', () => ({
  recordActivity: (...args: unknown[]) => recordActivity(...args),
}));

vi.mock('@/lib/channels/account-channel-types', () => ({
  loadAccountChannelTypes: vi.fn(async () => ['whatsapp_cloud']),
}));

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { replaceRpcs } from '@/lib/service/test-replace-rpcs';
import { ApiError } from '@/lib/api/v1/respond';

import * as list from './route';
import * as schema from './schema/route';
import * as one from './[id]/route';
import * as duplicate from './[id]/duplicate/route';
import * as activate from './[id]/activate/route';
import * as deactivate from './[id]/deactivate/route';

function seed(): Record<string, Row[]> {
  return {
    accounts: [
      { id: A, owner_user_id: 'owner-a' },
      { id: B, owner_user_id: 'owner-b' },
    ],
    automations: [
      {
        id: AUTO_A,
        account_id: A,
        user_id: 'owner-a',
        name: 'Boas-vindas',
        description: null,
        is_active: false,
        trigger_type: 'new_message_received',
        trigger_config: {},
        channel_id: null,
        created_at: '2026-12-01T00:00:00.000Z',
      },
      {
        id: AUTO_B,
        account_id: B,
        user_id: 'owner-b',
        name: 'Da B',
        is_active: false,
        trigger_type: 'new_message_received',
        trigger_config: {},
        channel_id: null,
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ],
    automation_steps: [
      {
        id: 'st-a',
        automation_id: AUTO_A,
        parent_step_id: null,
        branch: null,
        step_type: 'send_message',
        step_config: { text: 'oi' },
        position: 0,
      },
    ],
    channels: [
      { id: CH_A, account_id: A, type: 'whatsapp_cloud', status: 'connected' },
    ],
    tags: [
      { id: TAG_A, account_id: A },
      { id: TAG_B, account_id: B },
    ],
    pipelines: [
      { id: PIPE_A, account_id: A },
      { id: PIPE_B, account_id: B },
    ],
    pipeline_stages: [
      { id: STAGE_A, pipeline_id: PIPE_A },
      { id: STAGE_B, pipeline_id: PIPE_B },
    ],
    profiles: [],
    custom_fields: [],
  };
}

let fake: ReturnType<typeof fakeDb>;

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (path: string, method = 'GET', body?: unknown) =>
  new Request(`https://crm.test/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  });
const json = async (res: Response) => (await res.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const row = (id: string) => fake.tables.automations.find((r) => r.id === id);

beforeEach(() => {
  vi.clearAllMocks();
  const s = seed();
  fake = fakeDb(s, { rpc: replaceRpcs(s) });
  h.db = fake.db;
  h.scopeError = null;
});

describe('scopes and budgets', () => {
  it('reads ask automations:read and do not pay the config budget', async () => {
    await list.GET(req('/automations'));
    await one.GET(req(`/automations/${AUTO_A}`), params(AUTO_A));
    await schema.GET(req('/automations/schema'));
    expect(requireApiKey.mock.calls.map((c) => c[1])).toEqual([
      'automations:read',
      'automations:read',
      'automations:read',
    ]);
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
  });

  it('every write asks automations:write and pays the config budget', async () => {
    await list.POST(
      req('/automations', 'POST', {
        name: 'X',
        trigger_type: 'new_message_received',
      })
    );
    await one.PATCH(
      req(`/automations/${AUTO_A}`, 'PATCH', { name: 'Y' }),
      params(AUTO_A)
    );
    await duplicate.POST(
      req(`/automations/${AUTO_A}/duplicate`, 'POST'),
      params(AUTO_A)
    );
    await activate.POST(
      req(`/automations/${AUTO_A}/activate`, 'POST'),
      params(AUTO_A)
    );
    await deactivate.POST(
      req(`/automations/${AUTO_A}/deactivate`, 'POST'),
      params(AUTO_A)
    );
    await one.DELETE(req(`/automations/${AUTO_A}`, 'DELETE'), params(AUTO_A));
    expect(new Set(requireApiKey.mock.calls.map((c) => c[1]))).toEqual(
      new Set(['automations:write'])
    );
    expect(requireConfigWriteBudget).toHaveBeenCalledTimes(6);
  });

  it('missing scope → the guard error envelope, nothing written', async () => {
    h.scopeError = new ApiError('forbidden', 'missing scope', 403);
    const res = await list.POST(
      req('/automations', 'POST', {
        name: 'X',
        trigger_type: 'new_message_received',
      })
    );
    expect(res.status).toBe(403);
    expect((await json(res)).error.code).toBe('forbidden');
    expect(fake.writes).toHaveLength(0);
  });

  it('Idempotency-Key wraps only create and duplicate', async () => {
    await list.POST(
      req('/automations', 'POST', {
        name: 'X',
        trigger_type: 'new_message_received',
      })
    );
    await duplicate.POST(
      req(`/automations/${AUTO_A}/duplicate`, 'POST'),
      params(AUTO_A)
    );
    await activate.POST(
      req(`/automations/${AUTO_A}/activate`, 'POST'),
      params(AUTO_A)
    );
    expect(withIdempotency).toHaveBeenCalledTimes(2);
  });
});

describe('GET /api/v1/automations', () => {
  it('lists only the key account, without account_id/user_id', async () => {
    const res = await list.GET(req('/automations'));
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.data.map((a: Row) => a.id)).toEqual([AUTO_A]);
    expect(body.data[0]).not.toHaveProperty('account_id');
    expect(body.data[0]).not.toHaveProperty('user_id');
    expect(body.meta).toEqual({ next_cursor: null });
  });

  it('filters by is_active and pages with a cursor', async () => {
    const res = await list.GET(req('/automations?is_active=true&limit=1'));
    expect((await json(res)).data).toEqual([]);
    fake.tables.automations.push({
      ...fake.tables.automations[0],
      id: 'aaaaaaaa-1111-4000-8000-000000000009',
    });
    const page = await json(await list.GET(req('/automations?limit=1')));
    expect(page.data).toHaveLength(1);
    expect(typeof page.meta.next_cursor).toBe('string');
  });

  it('a bad filter is 400', async () => {
    expect((await list.GET(req('/automations?is_active=yes'))).status).toBe(
      400
    );
    expect((await list.GET(req('/automations?trigger_type=nope'))).status).toBe(
      400
    );
  });
});

describe('POST /api/v1/automations', () => {
  const body = {
    name: 'Nova',
    trigger_type: 'tag_added',
    trigger_config: { tag_id: TAG_A },
    steps: [
      {
        step_type: 'condition',
        step_config: { subject: 'tag_presence', operand: TAG_A },
        branches: {
          yes: [{ step_type: 'add_tag', step_config: { tag_id: TAG_A } }],
          no: [],
        },
      },
    ],
  };

  it('201: created INACTIVE in the key account, owner as author, steps tree', async () => {
    const res = await list.POST(req('/automations', 'POST', body));
    expect(res.status).toBe(201);
    const { data } = await json(res);
    expect(data).toMatchObject({ name: 'Nova', is_active: false });
    expect(data).not.toHaveProperty('account_id');
    expect(data.steps).toHaveLength(1);
    expect(data.steps[0].branches.yes[0].step_type).toBe('add_tag');
    expect(row(data.id)).toMatchObject({ account_id: A, user_id: 'owner-a' });
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'automation.created',
        actor: { kind: 'api', keyId: 'key-1', keyName: 'Zapier' },
      })
    );
  });

  it('is_active → 400 bad_request (P-16), nothing written', async () => {
    const res = await list.POST(
      req('/automations', 'POST', { ...body, is_active: true })
    );
    expect(res.status).toBe(400);
    const err = (await json(res)).error;
    expect(err.code).toBe('bad_request');
    expect(err.message).toContain('/activate');
    expect(fake.writes).toHaveLength(0);
  });

  it.each([
    [{ ...body, extra: 1 }, 'not a known field'],
    [{ ...body, name: '' }, "'name'"],
    [{ ...body, trigger_type: 'nope' }, "'trigger_type'"],
    [{ ...body, trigger_config: [] }, "'trigger_config'"],
    [{ ...body, channel_id: 'x' }, "'channel_id'"],
    [{ ...body, steps: {} }, "'steps'"],
    [
      { ...body, steps: [{ id: 'st-a', step_type: 'add_tag' }] },
      'not accepted',
    ],
    [{ ...body, steps: [{ step_type: 'teleport' }] }, 'step_type'],
    [
      {
        ...body,
        steps: [{ step_type: 'add_tag', branches: { yes: [] } }],
      },
      'only allowed on a condition',
    ],
    [{ trigger_type: 'new_message_received' }, "'name' and 'trigger_type'"],
    [[1, 2], 'JSON object'],
  ])('bad body %#: 400 bad_request, nothing written', async (b, msg) => {
    const res = await list.POST(req('/automations', 'POST', b));
    expect(res.status).toBe(400);
    const err = (await json(res)).error;
    expect(err.code).toBe('bad_request');
    expect(err.message).toContain(msg);
    expect(fake.writes).toHaveLength(0);
  });

  it('malformed JSON is 400', async () => {
    const res = await list.POST(req('/automations', 'POST', '{nope'));
    expect(res.status).toBe(400);
  });

  it('unknown template → 400 unknown_template; a known one fills the rest', async () => {
    const bad = await list.POST(
      req('/automations', 'POST', { template: 'nope' })
    );
    expect(bad.status).toBe(400);
    expect((await json(bad)).error.code).toBe('unknown_template');

    // Q-21: nome do protótipo não é modelo.
    for (const template of ['constructor', '__proto__', 'toString']) {
      const proto = await list.POST(req('/automations', 'POST', { template }));
      expect(proto.status).toBe(400);
      expect((await json(proto)).error.code).toBe('unknown_template');
    }

    const good = await list.POST(
      req('/automations', 'POST', { template: 'welcome_message' })
    );
    expect(good.status).toBe(201);
    const { data } = await json(good);
    expect(data.is_active).toBe(false);
    expect(data.steps.length).toBeGreaterThan(0);
  });

  it('an id of another account → 400 invalid_reference with the paths', async () => {
    const res = await list.POST(
      req('/automations', 'POST', {
        ...body,
        trigger_config: { tag_id: TAG_B },
        steps: [
          {
            step_type: 'create_deal',
            step_config: {
              pipeline_id: PIPE_A,
              stage_id: STAGE_B,
              title: 'x',
            },
          },
        ],
      })
    );
    expect(res.status).toBe(400);
    const err = (await json(res)).error;
    expect(err.code).toBe('invalid_reference');
    expect(err.details.references.map((r: Row) => r.path)).toEqual([
      'trigger.tag_id',
      'steps[0].stage_id',
    ]);
    expect(fake.writes).toHaveLength(0);
  });

  it('channel of another account → 400 channel_not_in_account', async () => {
    const res = await list.POST(
      req('/automations', 'POST', {
        ...body,
        channel_id: 'bbbbbbbb-5555-4000-8000-000000000002',
      })
    );
    expect(res.status).toBe(400);
    expect((await json(res)).error.code).toBe('channel_not_in_account');
  });

  it('dry_run: 200 with would_write, nothing written, no activity', async () => {
    const res = await list.POST(req('/automations?dry_run=true', 'POST', body));
    expect(res.status).toBe(200);
    const { data } = await json(res);
    expect(data).toMatchObject({ dry_run: true, valid: true, issues: [] });
    expect(data.would_write.automation).toMatchObject({
      name: 'Nova',
      is_active: false,
    });
    expect(fake.writes).toHaveLength(0);
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

describe('GET / PATCH / DELETE /api/v1/automations/{id}', () => {
  it('another account → 404 not_found everywhere, nothing written', async () => {
    const calls = [
      one.GET(req(`/automations/${AUTO_B}`), params(AUTO_B)),
      one.PATCH(
        req(`/automations/${AUTO_B}`, 'PATCH', { name: 'x' }),
        params(AUTO_B)
      ),
      one.DELETE(req(`/automations/${AUTO_B}`, 'DELETE'), params(AUTO_B)),
      duplicate.POST(
        req(`/automations/${AUTO_B}/duplicate`, 'POST'),
        params(AUTO_B)
      ),
      activate.POST(
        req(`/automations/${AUTO_B}/activate`, 'POST'),
        params(AUTO_B)
      ),
      deactivate.POST(
        req(`/automations/${AUTO_B}/deactivate`, 'POST'),
        params(AUTO_B)
      ),
    ];
    for (const res of await Promise.all(calls)) {
      expect(res.status).toBe(404);
      expect((await json(res)).error.code).toBe('not_found');
    }
    expect(fake.writes).toHaveLength(0);
    expect(row(AUTO_B)?.name).toBe('Da B');
  });

  it('GET returns the automation with its steps', async () => {
    const { data } = await json(
      await one.GET(req(`/automations/${AUTO_A}`), params(AUTO_A))
    );
    expect(data).toMatchObject({ id: AUTO_A, name: 'Boas-vindas' });
    expect(data.steps).toEqual([
      {
        id: 'st-a',
        step_type: 'send_message',
        step_config: { text: 'oi' },
        branches: { yes: [], no: [] },
      },
    ]);
  });

  it('PATCH changes only what was sent and answers the automation', async () => {
    const res = await one.PATCH(
      req(`/automations/${AUTO_A}`, 'PATCH', { name: 'Renomeada' }),
      params(AUTO_A)
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({
      id: AUTO_A,
      name: 'Renomeada',
      is_active: false,
    });
  });

  it('PATCH is_active → 400; empty PATCH → 400', async () => {
    for (const b of [{ is_active: true }, {}]) {
      const res = await one.PATCH(
        req(`/automations/${AUTO_A}`, 'PATCH', b),
        params(AUTO_A)
      );
      expect(res.status).toBe(400);
    }
    expect(fake.writes).toHaveLength(0);
  });

  it('PATCH that breaks an ACTIVE automation → 422 validation_failed (P-11)', async () => {
    row(AUTO_A)!.is_active = true;
    const res = await one.PATCH(
      req(`/automations/${AUTO_A}`, 'PATCH', { steps: [] }),
      params(AUTO_A)
    );
    expect(res.status).toBe(422);
    const err = (await json(res)).error;
    expect(err.code).toBe('validation_failed');
    expect(err.details.issues[0].path).toBe('steps');
    expect(fake.writes).toHaveLength(0);
  });

  it('PATCH dry run of the same → 200 valid:false with issues', async () => {
    row(AUTO_A)!.is_active = true;
    const res = await one.PATCH(
      req(`/automations/${AUTO_A}?dry_run=true`, 'PATCH', { steps: [] }),
      params(AUTO_A)
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({
      dry_run: true,
      valid: false,
    });
  });

  it('DELETE: 200 { id, deleted }, gone; dry_run is refused', async () => {
    const refused = await one.DELETE(
      req(`/automations/${AUTO_A}?dry_run=true`, 'DELETE'),
      params(AUTO_A)
    );
    expect(refused.status).toBe(400);
    expect(row(AUTO_A)).toBeDefined();

    const res = await one.DELETE(
      req(`/automations/${AUTO_A}`, 'DELETE'),
      params(AUTO_A)
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ id: AUTO_A, deleted: true });
    expect(row(AUTO_A)).toBeUndefined();
  });
});

describe('duplicate / activate / deactivate', () => {
  it('duplicate: 201, inactive copy with the steps', async () => {
    const res = await duplicate.POST(
      req(`/automations/${AUTO_A}/duplicate`, 'POST'),
      params(AUTO_A)
    );
    expect(res.status).toBe(201);
    const { data } = await json(res);
    expect(data).toMatchObject({
      name: 'Boas-vindas (Copy)',
      is_active: false,
    });
    expect(data.steps).toHaveLength(1);
  });

  it('activate: valid → active, then repeating it writes nothing', async () => {
    const res = await activate.POST(
      req(`/automations/${AUTO_A}/activate`, 'POST'),
      params(AUTO_A)
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data.is_active).toBe(true);
    expect(recordActivity).toHaveBeenCalledTimes(1);

    const before = fake.writes.length;
    const again = await activate.POST(
      req(`/automations/${AUTO_A}/activate`, 'POST'),
      params(AUTO_A)
    );
    expect(again.status).toBe(200);
    expect(fake.writes).toHaveLength(before);
    expect(recordActivity).toHaveBeenCalledTimes(1);
  });

  it('activate without steps → 422; dry run → 200 valid:false; stays inactive', async () => {
    fake.tables.automation_steps = [];
    const dry = await activate.POST(
      req(`/automations/${AUTO_A}/activate?dry_run=true`, 'POST'),
      params(AUTO_A)
    );
    expect(dry.status).toBe(200);
    expect((await json(dry)).data.valid).toBe(false);

    const res = await activate.POST(
      req(`/automations/${AUTO_A}/activate`, 'POST'),
      params(AUTO_A)
    );
    expect(res.status).toBe(422);
    expect(row(AUTO_A)?.is_active).toBe(false);
  });

  it('deactivate: active → inactive', async () => {
    row(AUTO_A)!.is_active = true;
    const res = await deactivate.POST(
      req(`/automations/${AUTO_A}/deactivate`, 'POST'),
      params(AUTO_A)
    );
    expect(res.status).toBe(200);
    expect(row(AUTO_A)?.is_active).toBe(false);
  });
});

describe('GET /api/v1/automations/schema', () => {
  it('serves the schema document', async () => {
    const { data } = await json(await schema.GET(req('/automations/schema')));
    expect(data.title).toBe('ZAP CRM BR automations');
    expect(Object.keys(data.$defs.steps)).toContain('send_message');
  });
});
