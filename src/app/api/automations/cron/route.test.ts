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
}));

vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => {},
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
  scanSessionWindows: vi.fn(),
}));
vi.mock('@/lib/automations/schedule-scan', () => ({ scanSchedules: vi.fn() }));
vi.mock('@/lib/retention/sweep', () => ({ runMessageRetention: vi.fn() }));
vi.mock('@/lib/plans/lifecycle', () => ({ runPlanLifecycle: vi.fn() }));
vi.mock('@/lib/notifications/dispatch', () => ({ deliverPending: vi.fn() }));
vi.mock('@/lib/forms/sweep', () => ({
  runFormsSweep: vi.fn(),
  shouldLogFormsSweep: vi.fn(),
}));
vi.mock('@/lib/ai/ingest/indexer', () => ({ sweepKnowledgeIndexing: vi.fn() }));
vi.mock('@/lib/ai/tuning/retention', () => ({
  sweepAiTuningRetention: vi.fn(),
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
