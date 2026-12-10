import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 091 A-14: o ator é parâmetro. O console continua gravando
// `console:<email>`; a API de plataforma grava `api:<prefixo da chave>`.
// Cobre as quatro escritas que as duas portas compartilham.

vi.mock('@/lib/notifications/emit', () => ({ emitSystemEvent: vi.fn() }));
vi.mock('@/lib/activity/record', () => ({ recordActivity: vi.fn() }));
vi.mock('@/lib/webhooks/deliver', () => ({ dispatchWebhookEvent: vi.fn() }));

const setPlanPeriodEnd = vi.fn();
vi.mock('@/lib/plans/period-end', () => ({
  setPlanPeriodEnd: (...args: unknown[]) => setPlanPeriodEnd(...args),
}));

const changeAccountPlan = vi.fn();
vi.mock('./plan-actions', () => ({
  changeAccountPlan: (...args: unknown[]) => changeAccountPlan(...args),
}));

import { changePlanPeriodEnd } from './billing-console';
import { blockAccount } from './block';
import { makeFakeDb } from './fake-db.test-helper';
import { changeAccountPlanFromBody } from './plan-console';
import { resolvePlanRequest } from './requests-console';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const API_ACTOR = 'api:zapcrm_platform_AbCd1234';
const CONSOLE_ACTOR = 'console:bruno@zapcrmbr.com';

beforeEach(() => {
  changeAccountPlan.mockResolvedValue({
    ok: true,
    accountPlan: {
      accountId: ACCOUNT,
      planId: 'p1',
      status: 'active',
      limitOverrides: {},
      note: null,
    },
  });
  setPlanPeriodEnd.mockResolvedValue({
    ok: true,
    change: {
      previousPeriodEnd: null,
      newPeriodEnd: '2027-01-10T03:00:00Z',
      previousStatus: 'active',
      newStatus: 'active',
      billingCycle: 'monthly',
    },
  });
});

describe('blockAccount', () => {
  it('pelo console: console:<email> no bloqueio e na auditoria', async () => {
    const fake = makeFakeDb({
      'accounts.update': { data: { id: ACCOUNT, name: 'Conta' } },
    });
    await blockAccount(
      fake.client,
      { ownerEmail: 'bruno@zapcrmbr.com' },
      ACCOUNT,
      null
    );
    expect(fake.updates('accounts')[0].blocked_by).toBe(CONSOLE_ACTOR);
    expect(fake.inserts('platform_audit_log')[0].actor).toBe(CONSOLE_ACTOR);
  });

  it('pela API: api:<prefixo> no bloqueio e na auditoria', async () => {
    const fake = makeFakeDb({
      'accounts.update': { data: { id: ACCOUNT, name: 'Conta' } },
    });
    await blockAccount(fake.client, { actor: API_ACTOR }, ACCOUNT, 'teste');
    expect(fake.updates('accounts')[0].blocked_by).toBe(API_ACTOR);
    expect(fake.inserts('platform_audit_log')[0]).toMatchObject({
      actor: API_ACTOR,
      action: 'account.block',
      account_id: ACCOUNT,
    });
  });
});

describe('changeAccountPlanFromBody', () => {
  it.each([CONSOLE_ACTOR, API_ACTOR])(
    'grava plan.change com o ator recebido (%s)',
    async (actor) => {
      const fake = makeFakeDb();
      const res = await changeAccountPlanFromBody(fake.client, {
        accountId: ACCOUNT,
        actor,
        body: { planCode: 'pro', reason: 'upgrade' },
      });
      expect(res.ok).toBe(true);
      expect(changeAccountPlan.mock.calls[0][1].actor).toBe(actor);
      expect(fake.inserts('platform_audit_log')[0]).toMatchObject({
        actor,
        action: 'plan.change',
        account_id: ACCOUNT,
      });
    }
  );

  it('corpo nulo → 400 sem escrever', async () => {
    const fake = makeFakeDb();
    const res = await changeAccountPlanFromBody(fake.client, {
      accountId: ACCOUNT,
      actor: API_ACTOR,
      body: null,
    });
    expect(res).toMatchObject({ ok: false, status: 400 });
    expect(changeAccountPlan).not.toHaveBeenCalled();
  });
});

describe('changePlanPeriodEnd', () => {
  const body = { date: '2099-01-10' };
  const now = new Date('2098-12-01T12:00:00Z');

  it('sem `actor`: console:<email> (comportamento do console)', async () => {
    const fake = makeFakeDb();
    await changePlanPeriodEnd(fake.client, {
      accountId: ACCOUNT,
      ownerEmail: 'bruno@zapcrmbr.com',
      body,
      now,
    });
    expect(setPlanPeriodEnd.mock.calls[0][1].actor).toBe(CONSOLE_ACTOR);
    expect(fake.inserts('platform_audit_log')[0].actor).toBe(CONSOLE_ACTOR);
  });

  it('com `actor`: api:<prefixo> vence o e-mail', async () => {
    const fake = makeFakeDb();
    await changePlanPeriodEnd(fake.client, {
      accountId: ACCOUNT,
      ownerEmail: 'bruno@zapcrmbr.com',
      actor: API_ACTOR,
      body,
      now,
    });
    expect(setPlanPeriodEnd.mock.calls[0][1].actor).toBe(API_ACTOR);
    expect(fake.inserts('platform_audit_log')[0].actor).toBe(API_ACTOR);
  });
});

describe('resolvePlanRequest', () => {
  it('recusar grava plan.request.reject com o ator da API', async () => {
    const fake = makeFakeDb({
      'plan_change_requests.select': {
        data: {
          id: 'r1',
          account_id: ACCOUNT,
          requested_plan_id: 'p2',
          status: 'pending',
        },
      },
      'plan_change_requests.update': {
        data: {
          id: 'r1',
          status: 'rejected',
          resolved_at: 'x',
          resolved_note: null,
        },
      },
    });
    const res = await resolvePlanRequest(fake.client, {
      id: 'r1',
      decision: 'rejected',
      note: null,
      actor: API_ACTOR,
    });
    expect(res.ok).toBe(true);
    expect(changeAccountPlan).not.toHaveBeenCalled();
    expect(fake.inserts('platform_audit_log')[0]).toMatchObject({
      actor: API_ACTOR,
      action: 'plan.request.reject',
    });
  });

  it('já resolvida → 409 com o mesmo texto do console', async () => {
    const fake = makeFakeDb({
      'plan_change_requests.select': {
        data: {
          id: 'r1',
          account_id: ACCOUNT,
          requested_plan_id: 'p2',
          status: 'approved',
        },
      },
    });
    const res = await resolvePlanRequest(fake.client, {
      id: 'r1',
      decision: 'approved',
      note: null,
      actor: API_ACTOR,
    });
    expect(res).toMatchObject({
      ok: false,
      status: 409,
      error: "Request is already 'approved'",
    });
  });
});
