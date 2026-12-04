import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 F7: the v1 broadcast routes — guards and wiring. The rules
// (states, account scoping, the race with the cron) are proven against an
// in-memory database in src/lib/broadcasts/service.test.ts; here the
// service is spied so each route shows WHICH scope it asks, which budgets
// it pays, whether `Idempotency-Key` wraps it, and that dry run never
// reaches the immediate send. Nothing here talks to Meta.

const h = vi.hoisted(() => ({
  scopes: [] as string[],
  authError: null as unknown,
}));

const KEY = {
  supabase: {},
  accountId: 'aaaaaaaa-0000-4000-8000-000000000001',
  keyId: 'key-1',
  keyName: 'Zapier',
};

const requireApiKey = vi.fn(async (_req: Request, scope: string) => {
  if (h.authError) throw h.authError;
  if (!h.scopes.includes(scope)) {
    const { ApiError } = await import('@/lib/api/v1/respond');
    throw new ApiError('forbidden', `missing scope ${scope}`, 403);
  }
  return { ...KEY, scopes: h.scopes };
});
const requireApiKeyAny = vi.fn(
  async (_req: Request, scopes: readonly string[]) => {
    if (h.authError) throw h.authError;
    if (!scopes.some((s) => h.scopes.includes(s))) {
      const { ApiError } = await import('@/lib/api/v1/respond');
      throw new ApiError('forbidden', `missing scope ${scopes[0]}`, 403);
    }
    return { ...KEY, scopes: h.scopes };
  }
);
vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: (...a: [Request, string]) => requireApiKey(...a),
  requireApiKeyAny: (...a: [Request, readonly string[]]) =>
    requireApiKeyAny(...a),
}));

const requireConfigWriteBudget = vi.fn();
vi.mock('@/lib/api/v1/config-write-limit', () => ({
  requireConfigWriteBudget: (...a: unknown[]) => requireConfigWriteBudget(...a),
}));

const requirePlanFeature = vi.fn(async () => {});
vi.mock('@/lib/api/v1/plan-feature', () => ({
  requirePlanFeature: (...a: unknown[]) => requirePlanFeature(...(a as [])),
}));

const checkRateLimit = vi.fn(() => ({
  success: true,
  limit: 5,
  remaining: 4,
  reset: 0,
}));
vi.mock('@/lib/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  checkRateLimit: (...a: unknown[]) => checkRateLimit(...(a as [])),
}));

const withIdempotency = vi.fn(
  (_k: unknown, _r: unknown, _b: unknown, handler: () => Promise<Response>) =>
    handler()
);
vi.mock('@/lib/api/v1/idempotency', () => ({
  withIdempotency: (...a: Parameters<typeof withIdempotency>) =>
    withIdempotency(...a),
}));

vi.mock('@/lib/api/v1/contacts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/v1/contacts')>()),
  resolveAuditUserId: vi.fn(async () => 'owner-a'),
}));

const after = vi.fn();
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (...a: unknown[]) => after(...a),
}));

const createBroadcast = vi.fn(async () => ({
  broadcastId: 'b-imm',
  channelId: 'ch-a',
  planned: [{ to: '1' }],
  rejected: 0,
}));
const deliverBroadcast = vi.fn(async () => {});
vi.mock('@/lib/whatsapp/broadcast-core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp/broadcast-core')>()),
  createBroadcast: (...a: unknown[]) => createBroadcast(...(a as [])),
  deliverBroadcast: (...a: unknown[]) => deliverBroadcast(...(a as [])),
}));

const ID = 'aaaaaaaa-1111-4000-8000-000000000001';
const ROW = {
  id: ID,
  name: 'Julho',
  status: 'draft',
  source: null,
  template_name: 'promo',
  template_language: 'pt_BR',
  template_variables: {},
  audience_filter: { type: 'tags', tagIds: ['t1'], excludeTagIds: [] },
  channel_id: null,
  header_media_url: null,
  check_before_send: false,
  scheduled_at: null,
  scheduled_timezone: null,
  window_override: false,
  variant_label: null,
  parent_broadcast_id: null,
  ab_split_percent: null,
  total_recipients: 0,
  sent_count: 0,
  delivered_count: 0,
  read_count: 0,
  replied_count: 0,
  failed_count: 0,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: null,
};

const service = vi.hoisted(() => ({
  getBroadcast: vi.fn(),
  listBroadcastsPage: vi.fn(),
  createBroadcastDraft: vi.fn(),
  updateBroadcastDraft: vi.fn(),
  deleteBroadcastDraft: vi.fn(),
  unscheduleBroadcast: vi.fn(),
  scheduleBroadcastDraft: vi.fn(),
  sendBroadcastDraft: vi.fn(),
}));
vi.mock('@/lib/broadcasts/service', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/broadcasts/service')>()),
  ...service,
}));

import * as list from './route';
import * as one from './[id]/route';
import * as schedule from './[id]/schedule/route';
import * as send from './[id]/send/route';
import * as cancel from './[id]/cancel/route';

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

const DRAFT_BODY = {
  draft: true,
  template_name: 'promo',
  template_language: 'pt_BR',
  audience: { type: 'tags', tag_ids: ['t1'] },
};
const LEGACY_BODY = {
  template_name: 'promo',
  recipients: [{ to: '+5511999990001', params: ['Ana'] }],
};

beforeEach(() => {
  vi.clearAllMocks();
  h.scopes = ['broadcasts:read', 'broadcasts:write', 'broadcasts:send'];
  h.authError = null;
  checkRateLimit.mockReturnValue({
    success: true,
    limit: 5,
    remaining: 4,
    reset: 0,
  });
  service.getBroadcast.mockResolvedValue(ROW);
  service.listBroadcastsPage.mockResolvedValue({
    items: [ROW],
    hasMore: false,
  });
  service.createBroadcastDraft.mockResolvedValue({ dryRun: false, value: ROW });
  service.updateBroadcastDraft.mockResolvedValue({ dryRun: false, value: ROW });
  service.deleteBroadcastDraft.mockResolvedValue({
    dryRun: false,
    value: { id: ID, deleted: true },
  });
  service.unscheduleBroadcast.mockResolvedValue(ROW);
  service.scheduleBroadcastDraft.mockResolvedValue({
    dryRun: false,
    value: { ...ROW, status: 'scheduled' },
  });
  service.sendBroadcastDraft.mockResolvedValue({
    dryRun: false,
    value: {
      plan: { broadcastId: ID },
      summary: { broadcast_id: ID, status: 'sending' },
    },
  });
});

describe('POST /api/v1/broadcasts — immediate launch (unchanged contract)', () => {
  it('still launches with broadcasts:send and answers 202', async () => {
    h.scopes = ['broadcasts:send'];
    const res = await list.POST(req('/broadcasts', 'POST', LEGACY_BODY));
    expect(res.status).toBe(202);
    expect((await json(res)).data).toEqual({
      broadcast_id: 'b-imm',
      channel_id: 'ch-a',
      status: 'sending',
      total_recipients: 1,
      accepted: 1,
      rejected: 0,
    });
    expect(createBroadcast).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    // Per-recipient params keep working on this path.
    expect(createBroadcast.mock.calls[0]).toContainEqual(
      expect.objectContaining({
        recipients: [{ to: '+5511999990001', params: ['Ana'] }],
      })
    );
  });

  it('gains Idempotency-Key (M-11)', async () => {
    await list.POST(req('/broadcasts', 'POST', LEGACY_BODY));
    expect(withIdempotency).toHaveBeenCalledTimes(1);
  });

  it('?dry_run=true is refused instead of sending for real', async () => {
    const res = await list.POST(
      req('/broadcasts?dry_run=true', 'POST', LEGACY_BODY)
    );
    expect(res.status).toBe(400);
    expect(createBroadcast).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
  });

  it('a write-only key cannot launch (403), nothing sent', async () => {
    h.scopes = ['broadcasts:write'];
    const res = await list.POST(req('/broadcasts', 'POST', LEGACY_BODY));
    expect(res.status).toBe(403);
    expect(createBroadcast).not.toHaveBeenCalled();
  });

  it('does not read the plan item nor the config budget', async () => {
    await list.POST(req('/broadcasts', 'POST', LEGACY_BODY));
    expect(requirePlanFeature).not.toHaveBeenCalled();
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
  });

  it('draft: false is the immediate launch', async () => {
    const res = await list.POST(
      req('/broadcasts', 'POST', { ...LEGACY_BODY, draft: false })
    );
    expect(res.status).toBe(202);
    expect(service.createBroadcastDraft).not.toHaveBeenCalled();
  });
});

describe('POST /api/v1/broadcasts — draft: true', () => {
  it('creates a draft with broadcasts:write only, never launching', async () => {
    h.scopes = ['broadcasts:write'];
    const res = await list.POST(req('/broadcasts', 'POST', DRAFT_BODY));
    expect(res.status).toBe(201);
    expect((await json(res)).data).toMatchObject({ id: ID, status: 'draft' });
    expect(createBroadcast).not.toHaveBeenCalled();
    expect(after).not.toHaveBeenCalled();
    expect(requireConfigWriteBudget).toHaveBeenCalledTimes(1);
    expect(requirePlanFeature).toHaveBeenCalledWith(
      expect.objectContaining({ keyId: 'key-1' }),
      'broadcasts_enabled'
    );
    expect(withIdempotency).toHaveBeenCalledTimes(1);
  });

  it('a send-only key cannot create drafts (403)', async () => {
    h.scopes = ['broadcasts:send'];
    const res = await list.POST(req('/broadcasts', 'POST', DRAFT_BODY));
    expect(res.status).toBe(403);
    expect(service.createBroadcastDraft).not.toHaveBeenCalled();
  });

  it('a non-boolean draft is 400 and nothing runs', async () => {
    const res = await list.POST(
      req('/broadcasts', 'POST', { ...DRAFT_BODY, draft: 'yes' })
    );
    expect(res.status).toBe(400);
    expect(service.createBroadcastDraft).not.toHaveBeenCalled();
    expect(createBroadcast).not.toHaveBeenCalled();
  });

  it('staged/csv audiences and per-recipient params are refused (P-9)', async () => {
    for (const body of [
      { ...DRAFT_BODY, audience: { type: 'staged' } },
      { ...DRAFT_BODY, audience: { type: 'csv' } },
      {
        ...DRAFT_BODY,
        audience: undefined,
        recipients: [{ to: '+5511999990001', params: ['x'] }],
      },
    ]) {
      const res = await list.POST(req('/broadcasts', 'POST', body));
      expect(res.status).toBe(400);
    }
    expect(service.createBroadcastDraft).not.toHaveBeenCalled();
  });

  it('dry run reaches the service flagged as dry run', async () => {
    service.createBroadcastDraft.mockResolvedValueOnce({
      dryRun: true,
      wouldWrite: { name: 'x' },
    });
    const res = await list.POST(
      req('/broadcasts?dry_run=true', 'POST', DRAFT_BODY)
    );
    expect(res.status).toBe(200);
    expect(service.createBroadcastDraft.mock.calls[0][0]).toMatchObject({
      dryRun: true,
    });
  });
});

describe('reads', () => {
  it('list asks broadcasts:read and the plan item; filters by status', async () => {
    const res = await list.GET(req('/broadcasts?status=scheduled&limit=10'));
    expect(res.status).toBe(200);
    expect(requireApiKey.mock.calls[0][1]).toBe('broadcasts:read');
    expect(service.listBroadcastsPage.mock.calls[0][1]).toMatchObject({
      limit: 10,
      status: 'scheduled',
    });
    const body = await json(res);
    expect(body.data[0]).not.toHaveProperty('account_id');
    expect(body.data[0].audience).toEqual({ type: 'tags', tag_ids: ['t1'] });
  });

  it('an unknown status filter is 400', async () => {
    const res = await list.GET(req('/broadcasts?status=paused'));
    expect(res.status).toBe(400);
    expect(service.listBroadcastsPage).not.toHaveBeenCalled();
  });

  it('GET /{id} accepts read OR send (P-8), no plan item', async () => {
    h.scopes = ['broadcasts:send'];
    const res = await one.GET(req(`/broadcasts/${ID}`), params(ID));
    expect(res.status).toBe(200);
    expect(requireApiKeyAny.mock.calls[0][1]).toEqual([
      'broadcasts:read',
      'broadcasts:send',
    ]);
    expect(requirePlanFeature).not.toHaveBeenCalled();
  });
});

describe('writes on /{id}', () => {
  it('PATCH asks broadcasts:write and pays the config budget', async () => {
    const res = await one.PATCH(
      req(`/broadcasts/${ID}`, 'PATCH', { name: 'Novo' }),
      params(ID)
    );
    expect(res.status).toBe(200);
    expect(requireApiKey.mock.calls[0][1]).toBe('broadcasts:write');
    expect(requireConfigWriteBudget).toHaveBeenCalledTimes(1);
    expect(service.updateBroadcastDraft.mock.calls[0][1]).toEqual({
      id: ID,
      patch: { name: 'Novo' },
    });
  });

  it('PATCH refuses state changes and recipients (400)', async () => {
    for (const body of [
      { status: 'scheduled' },
      { scheduled_at: '2026-12-08T15:00:00Z' },
      { recipients: [{ to: '+5511999990001' }] },
    ]) {
      const res = await one.PATCH(
        req(`/broadcasts/${ID}`, 'PATCH', body),
        params(ID)
      );
      expect(res.status).toBe(400);
    }
    expect(service.updateBroadcastDraft).not.toHaveBeenCalled();
  });

  it('DELETE asks broadcasts:write and refuses dry run', async () => {
    const res = await one.DELETE(
      req(`/broadcasts/${ID}`, 'DELETE'),
      params(ID)
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toEqual({ id: ID, deleted: true });
    const dry = await one.DELETE(
      req(`/broadcasts/${ID}?dry_run=true`, 'DELETE'),
      params(ID)
    );
    expect(dry.status).toBe(400);
    expect(service.deleteBroadcastDraft).toHaveBeenCalledTimes(1);
  });

  it('cancel asks broadcasts:write, no launch bucket, no dry run', async () => {
    const res = await cancel.POST(
      req(`/broadcasts/${ID}/cancel`, 'POST'),
      params(ID)
    );
    expect(res.status).toBe(200);
    expect(requireApiKey.mock.calls[0][1]).toBe('broadcasts:write');
    expect(checkRateLimit).not.toHaveBeenCalled();
    const dry = await cancel.POST(
      req(`/broadcasts/${ID}/cancel?dry_run=true`, 'POST'),
      params(ID)
    );
    expect(dry.status).toBe(400);
    expect(service.unscheduleBroadcast).toHaveBeenCalledTimes(1);
  });

  it('a send-only key cannot cancel or edit (403)', async () => {
    h.scopes = ['broadcasts:send'];
    const res = await cancel.POST(
      req(`/broadcasts/${ID}/cancel`, 'POST'),
      params(ID)
    );
    expect(res.status).toBe(403);
    expect(service.unscheduleBroadcast).not.toHaveBeenCalled();
  });
});

describe('schedule and send', () => {
  it('schedule asks broadcasts:send, pays the launch bucket, is idempotent', async () => {
    const res = await schedule.POST(
      req(`/broadcasts/${ID}/schedule`, 'POST', {
        scheduled_at: '2026-12-08T15:00:00Z',
      }),
      params(ID)
    );
    expect(res.status).toBe(200);
    expect(requireApiKey.mock.calls[0][1]).toBe('broadcasts:send');
    expect(checkRateLimit).toHaveBeenCalledWith(
      'broadcast:apikey:key-1',
      expect.anything()
    );
    expect(withIdempotency).toHaveBeenCalledTimes(1);
    expect(service.scheduleBroadcastDraft.mock.calls[0][1]).toEqual({
      id: ID,
      scheduledAt: new Date('2026-12-08T15:00:00Z'),
      timeZone: 'America/Sao_Paulo',
      windowOverride: false,
    });
  });

  it('a write-only key cannot schedule or send (403)', async () => {
    h.scopes = ['broadcasts:write', 'broadcasts:read'];
    const s = await schedule.POST(
      req(`/broadcasts/${ID}/schedule`, 'POST', {
        scheduled_at: '2026-12-08T15:00:00Z',
      }),
      params(ID)
    );
    const n = await send.POST(
      req(`/broadcasts/${ID}/send`, 'POST'),
      params(ID)
    );
    expect([s.status, n.status]).toEqual([403, 403]);
    expect(service.scheduleBroadcastDraft).not.toHaveBeenCalled();
    expect(service.sendBroadcastDraft).not.toHaveBeenCalled();
  });

  it('send: 202, fan-out in after() only once the plan exists', async () => {
    const res = await send.POST(
      req(`/broadcasts/${ID}/send`, 'POST'),
      params(ID)
    );
    expect(res.status).toBe(202);
    expect((await json(res)).data).toEqual({
      broadcast_id: ID,
      status: 'sending',
    });
    expect(after).toHaveBeenCalledTimes(1);
    expect(withIdempotency).toHaveBeenCalledTimes(1);
  });

  it('send: a service error (409) schedules no fan-out', async () => {
    const { ServiceError } = await import('@/lib/service/types');
    service.sendBroadcastDraft.mockRejectedValueOnce(
      new ServiceError('messaging_limit_exceeded', 'tier', 409)
    );
    const res = await send.POST(
      req(`/broadcasts/${ID}/send`, 'POST'),
      params(ID)
    );
    expect(res.status).toBe(409);
    expect((await json(res)).error.code).toBe('messaging_limit_exceeded');
    expect(after).not.toHaveBeenCalled();
  });

  it('Q-19: a refusal by the plan spends no budget (draft, edit, launch, dry run)', async () => {
    const { ApiError } = await import('@/lib/api/v1/respond');
    const notInPlan = () =>
      requirePlanFeature.mockRejectedValueOnce(
        new ApiError('feature_not_in_plan', 'Not in plan', 403) as never
      );
    notInPlan();
    const draft = await list.POST(req('/broadcasts', 'POST', DRAFT_BODY));
    notInPlan();
    const patch = await one.PATCH(
      req(`/broadcasts/${ID}`, 'PATCH', { name: 'X' }),
      params(ID)
    );
    notInPlan();
    const launch = await send.POST(
      req(`/broadcasts/${ID}/send`, 'POST'),
      params(ID)
    );
    notInPlan();
    const preview = await schedule.POST(
      req(`/broadcasts/${ID}/schedule?dry_run=true`, 'POST', {
        scheduled_at: '2026-12-08T15:00:00Z',
      }),
      params(ID)
    );
    expect([draft.status, patch.status, launch.status, preview.status]).toEqual(
      [403, 403, 403, 403]
    );
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it('send: dry run never schedules a fan-out', async () => {
    service.sendBroadcastDraft.mockResolvedValueOnce({
      dryRun: true,
      wouldWrite: { broadcast_id: ID },
    });
    const res = await send.POST(
      req(`/broadcasts/${ID}/send?dry_run=true`, 'POST'),
      params(ID)
    );
    expect(res.status).toBe(200);
    expect(after).not.toHaveBeenCalled();
  });

  it('dry run of schedule and send pays the config budget, not the launch bucket (Q-17)', async () => {
    service.sendBroadcastDraft.mockResolvedValueOnce({
      dryRun: true,
      wouldWrite: { broadcast_id: ID },
    });
    service.scheduleBroadcastDraft.mockResolvedValueOnce({
      dryRun: true,
      wouldWrite: { id: ID },
    });
    const s = await schedule.POST(
      req(`/broadcasts/${ID}/schedule?dry_run=true`, 'POST', {
        scheduled_at: '2026-12-08T15:00:00Z',
      }),
      params(ID)
    );
    const n = await send.POST(
      req(`/broadcasts/${ID}/send?dry_run=1`, 'POST'),
      params(ID)
    );
    expect([s.status, n.status]).toEqual([200, 200]);
    expect(checkRateLimit).not.toHaveBeenCalledWith(
      'broadcast:apikey:key-1',
      expect.anything()
    );
    expect(requireConfigWriteBudget).toHaveBeenCalledTimes(2);
  });

  it('dry run still answers with the launch bucket exhausted (Q-17)', async () => {
    checkRateLimit.mockReturnValue({
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    service.sendBroadcastDraft.mockResolvedValueOnce({
      dryRun: true,
      wouldWrite: { broadcast_id: ID },
    });
    const res = await send.POST(
      req(`/broadcasts/${ID}/send?dry_run=true`, 'POST'),
      params(ID)
    );
    expect(res.status).toBe(200);
  });

  it('a real launch does not pay the config budget (Q-17)', async () => {
    await send.POST(req(`/broadcasts/${ID}/send`, 'POST'), params(ID));
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
  });

  it('the launch bucket exhausted is 429 and nothing runs', async () => {
    checkRateLimit.mockReturnValue({
      success: false,
      limit: 5,
      remaining: 0,
      reset: Date.now() + 60_000,
    });
    const res = await send.POST(
      req(`/broadcasts/${ID}/send`, 'POST'),
      params(ID)
    );
    expect(res.status).toBe(429);
    expect(service.sendBroadcastDraft).not.toHaveBeenCalled();
  });
});
