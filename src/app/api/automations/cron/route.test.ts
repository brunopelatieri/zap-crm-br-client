import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 Q-24 — o dreno da fase 1 retoma a execução com a linha que o
// CLAIM devolve. Entre o `SELECT` das vencidas e o claim, trocar os passos
// da automação pode ter realocado a espera (a RPC da 114 trava a linha e
// muda `parent_step_id`/`branch`/`next_step_position`) ou cancelado; usar
// a linha do `SELECT` retomaria no lugar velho.

const h = vi.hoisted(() => ({
  due: [] as Record<string, unknown>[],
  claimed: null as Record<string, unknown> | null,
  claimFilters: [] as [string, unknown][],
  afterFns: [] as (() => unknown)[],
}));

vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (fn: () => unknown) => {
    h.afterFns.push(fn);
  },
}));

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => {
      let isUpdate = false;
      const b: Record<string, unknown> = {
        select: () => b,
        update: () => ((isUpdate = true), b),
        eq: (k: string, v: unknown) => {
          if (isUpdate) h.claimFilters.push([k, v]);
          return b;
        },
        lte: () => b,
        order: () => b,
        limit: () => Promise.resolve({ data: h.due, error: null }),
        maybeSingle: () => Promise.resolve({ data: h.claimed, error: null }),
      };
      return b;
    },
  }),
}));

const resume = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {});
vi.mock('@/lib/automations/engine', () => ({
  resumePendingExecution: (...args: unknown[]) => resume(...args),
}));
vi.mock('@/lib/automations/window-scan', () => ({
  scanSessionWindows: async () => ({ dispatched: 0, failed: 0 }),
}));
vi.mock('@/lib/automations/schedule-scan', () => ({
  scanSchedules: async () => ({ dispatched: 0, failed: 0, truncated: false }),
}));
vi.mock('@/lib/retention/sweep', () => ({
  runMessageRetention: async () => ({
    ran: false,
    activityLog: { enabled: false },
  }),
}));
vi.mock('@/lib/plans/lifecycle', () => ({
  runPlanLifecycle: async () => ({
    expiringNotices: 0,
    expired: 0,
    canceledApplied: 0,
    graceEnded: 0,
    errors: 0,
  }),
}));
vi.mock('@/lib/notifications/dispatch', () => ({
  deliverPending: async () => ({ claimed: 0 }),
}));
vi.mock('@/lib/forms/sweep', () => ({
  runFormsSweep: async () => ({}),
  shouldLogFormsSweep: () => false,
}));
const sweepKnowledge = vi.fn<
  (...a: unknown[]) => Promise<{ candidates: number }>
>(async () => ({ candidates: 0 }));
const sweepPlatformKnowledge = vi.fn<
  (...a: unknown[]) => Promise<{ candidates: number }>
>(async () => ({
  candidates: 0,
}));
vi.mock('@/lib/ai/ingest/indexer', () => ({
  sweepKnowledgeIndexing: (...a: unknown[]) => sweepKnowledge(...a),
}));
vi.mock('@/lib/platform/assistant/knowledge-indexing', () => ({
  sweepPlatformKnowledgeIndexing: (...a: unknown[]) =>
    sweepPlatformKnowledge(...a),
}));
vi.mock('@/lib/ai/tuning/retention', () => ({
  sweepAiTuningRetention: async () => ({}),
}));
const sweepOutbox = vi.fn<
  (...a: unknown[]) => Promise<{ ran: boolean; deleted: number }>
>(async () => ({ ran: true, deleted: 0 }));
vi.mock('@/lib/notifications/retention', () => ({
  sweepSystemNotificationsRetention: (...a: unknown[]) => sweepOutbox(...a),
}));

import { GET } from './route';

const row = (over: Record<string, unknown>) => ({
  id: 'pe-1',
  automation_id: 'auto-1',
  account_id: 'acct-1',
  user_id: 'user-1',
  contact_id: 'contact-1',
  log_id: 'log-1',
  parent_step_id: 'cond-old',
  branch: 'yes',
  next_step_position: 1,
  context: {},
  status: 'pending',
  ...over,
});

function call() {
  return GET(
    new Request('http://x/api/automations/cron', {
      headers: { 'x-cron-secret': 's3cret' },
    })
  );
}

beforeEach(() => {
  process.env.AUTOMATION_CRON_SECRET = 's3cret';
  h.due = [];
  h.claimed = null;
  h.claimFilters = [];
  resume.mockClear();
  h.afterFns = [];
  sweepKnowledge.mockClear();
  sweepPlatformKnowledge.mockClear();
  sweepOutbox.mockClear();
});

describe('GET /api/automations/cron — fase 1 (Q-24)', () => {
  it('retoma com a linha devolvida pelo claim, não com a do SELECT', async () => {
    h.due = [row({})];
    // A RPC da 114 realocou a espera para a condição nova antes do claim.
    h.claimed = row({
      status: 'running',
      parent_step_id: 'cond-new',
      next_step_position: 2,
    });

    const res = await call();

    expect(res.status).toBe(200);
    expect(h.claimFilters).toEqual([
      ['id', 'pe-1'],
      ['status', 'pending'],
    ]);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(resume.mock.calls[0][0]).toMatchObject({
      id: 'pe-1',
      parent_step_id: 'cond-new',
      branch: 'yes',
      next_step_position: 2,
    });
  });

  it('claim sem linha (cancelada ou já reivindicada): não retoma', async () => {
    h.due = [row({})];
    h.claimed = null;

    const res = await call();

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ processed: 0 });
    expect(resume).not.toHaveBeenCalled();
  });
});

describe('GET /api/automations/cron — fase 8b (SPEC 091 F2)', () => {
  it('varre também a base de conhecimento do produto, no mesmo cron', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    await Promise.all(h.afterFns.map((fn) => fn()));
    expect(sweepKnowledge).toHaveBeenCalledTimes(1);
    expect(sweepPlatformKnowledge).toHaveBeenCalledTimes(1);
  });

  it('sem o segredo do cron nada roda', async () => {
    const res = await GET(new Request('http://x/api/automations/cron'));
    expect(res.status).not.toBe(200);
    expect(sweepPlatformKnowledge).not.toHaveBeenCalled();
  });
});

describe('GET /api/automations/cron — fase 11 (SPEC 091 S-4)', () => {
  it('purga a outbox system_notifications no mesmo cron, sem agendador novo', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    await Promise.all(h.afterFns.map((fn) => fn()));
    expect(sweepOutbox).toHaveBeenCalledTimes(1);
    expect(sweepOutbox.mock.calls[0][1]).toBeInstanceOf(Date);
  });

  it('sem o segredo do cron a purga não roda', async () => {
    const res = await GET(new Request('http://x/api/automations/cron'));
    expect(res.status).not.toBe(200);
    await Promise.all(h.afterFns.map((fn) => fn()));
    expect(sweepOutbox).not.toHaveBeenCalled();
  });
});
