import { beforeEach, describe, expect, it, vi } from 'vitest';

// /api/platform/v1 (SPEC 091 F4a): cada rota pede o escopo certo à
// `requirePlatformApiKey` ANTES de qualquer outra coisa, devolve 404 sem
// tocar em nada quando a chave falha, chama a função de `src/lib/platform/`
// que o console usa, com `actor = 'api:<prefixo>'`, e passa pela guarda
// A-17 nas escritas sobre a conta.

import { ApiError } from '@/lib/api/v1/respond';

const requirePlatformApiKey = vi.fn();
vi.mock('@/lib/platform/api-keys', () => ({
  requirePlatformApiKey: (...args: unknown[]) => requirePlatformApiKey(...args),
}));

const { lib, fwd } = vi.hoisted(() => {
  const lib = {
    loadPlatformSummary: vi.fn(),
    listAccounts: vi.fn(),
    getAccountDetail: vi.fn(),
    getAccountPlan: vi.fn(),
    blockAccount: vi.fn(),
    unblockAccount: vi.fn(),
    refuseOwnAccount: vi.fn(),
    changeAccountPlanFromBody: vi.fn(),
    changePlanPeriodEnd: vi.fn(),
    recordManualPayment: vi.fn(),
    listPlansCatalog: vi.fn(),
    listPlanRequests: vi.fn(),
    getPlanRequest: vi.fn(),
    resolvePlanRequest: vi.fn(),
    listPlatformAudit: vi.fn(),
  };
  const fwd =
    (name: keyof typeof lib) =>
    (...args: unknown[]) =>
      lib[name](...args);
  return { lib, fwd };
});

vi.mock('@/lib/platform/summary-load', () => ({
  loadPlatformSummary: fwd('loadPlatformSummary'),
}));
vi.mock('@/lib/platform/accounts', () => ({
  listAccounts: fwd('listAccounts'),
  getAccountDetail: fwd('getAccountDetail'),
}));
vi.mock('@/lib/plans/account-plan', () => ({
  getAccountPlan: fwd('getAccountPlan'),
}));
vi.mock('@/lib/platform/block', () => ({
  blockAccount: fwd('blockAccount'),
  unblockAccount: fwd('unblockAccount'),
}));
vi.mock('@/lib/platform/api-self-guard', () => ({
  refuseOwnAccount: fwd('refuseOwnAccount'),
}));
vi.mock('@/lib/platform/plan-console', () => ({
  changeAccountPlanFromBody: fwd('changeAccountPlanFromBody'),
}));
vi.mock('@/lib/platform/billing-console', () => ({
  changePlanPeriodEnd: fwd('changePlanPeriodEnd'),
  recordManualPayment: fwd('recordManualPayment'),
}));
vi.mock('@/lib/platform/catalog-read', () => ({
  listPlansCatalog: fwd('listPlansCatalog'),
}));
vi.mock('@/lib/platform/requests-console', async (importActual) => ({
  ...(await importActual<typeof import('@/lib/platform/requests-console')>()),
  listPlanRequests: fwd('listPlanRequests'),
  getPlanRequest: fwd('getPlanRequest'),
  resolvePlanRequest: fwd('resolvePlanRequest'),
}));
vi.mock('@/lib/platform/audit-read', () => ({
  listPlatformAudit: fwd('listPlatformAudit'),
}));

import { GET as getSummary } from './summary/route';
import { GET as getAccounts } from './accounts/route';
import { GET as getAccount } from './accounts/[accountId]/route';
import { POST as postBlock } from './accounts/[accountId]/block/route';
import { POST as postUnblock } from './accounts/[accountId]/unblock/route';
import { PUT as putPlan } from './accounts/[accountId]/plan/route';
import { PUT as putPeriodEnd } from './accounts/[accountId]/billing/period-end/route';
import { POST as postPayment } from './accounts/[accountId]/billing/payments/route';
import { GET as getPlans } from './plans/route';
import { GET as getRequests } from './requests/route';
import {
  GET as getRequest,
  PATCH as patchRequest,
} from './requests/[requestId]/route';
import { GET as getAudit } from './audit/route';

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const REQUEST = '33333333-3333-4333-8333-333333333333';
const DB = { marker: 'service-role' };
const KEY = {
  db: DB,
  keyId: 'k1',
  keyPrefix: 'zapcrm_platform_AbCd1234',
  actor: 'api:zapcrm_platform_AbCd1234',
  scopes: ['platform:read', 'platform:accounts:write'],
  createdBy: 'owner-user',
  createdByEmail: 'bruno@zapcrmbr.com',
};

const none = { params: Promise.resolve({}) };
const acc = () => ({ params: Promise.resolve({ accountId: ACCOUNT }) });
const reqP = () => ({ params: Promise.resolve({ requestId: REQUEST }) });
const json = (body: unknown, method = 'POST') =>
  new Request('http://localhost/api/platform/v1/x', {
    method,
    body: JSON.stringify(body),
  });
const get = (qs = '') => new Request(`http://localhost/api/platform/v1/x${qs}`);

type Call = () => Promise<Response>;

// Matriz escopo × endpoint (SPEC 091 §5.5). Escrita à mão de propósito.
const MATRIX: [string, string, Call][] = [
  ['GET /summary', 'platform:read', () => getSummary(get(), none)],
  ['GET /accounts', 'platform:read', () => getAccounts(get(), none)],
  ['GET /accounts/{id}', 'platform:read', () => getAccount(get(), acc())],
  ['GET /plans', 'platform:read', () => getPlans(get(), none)],
  ['GET /requests', 'platform:read', () => getRequests(get(), none)],
  ['GET /requests/{id}', 'platform:read', () => getRequest(get(), reqP())],
  ['GET /audit', 'platform:read', () => getAudit(get(), none)],
  [
    'POST /accounts/{id}/block',
    'platform:accounts:write',
    () => postBlock(json({}), acc()),
  ],
  [
    'POST /accounts/{id}/unblock',
    'platform:accounts:write',
    () => postUnblock(json({}), acc()),
  ],
  [
    'PUT /accounts/{id}/plan',
    'platform:accounts:write',
    () => putPlan(json({}, 'PUT'), acc()),
  ],
  [
    'PUT /accounts/{id}/billing/period-end',
    'platform:accounts:write',
    () => putPeriodEnd(json({}, 'PUT'), acc()),
  ],
  [
    'POST /accounts/{id}/billing/payments',
    'platform:accounts:write',
    () => postPayment(json({}), acc()),
  ],
  [
    'PATCH /requests/{id}',
    'platform:accounts:write',
    () => patchRequest(json({ decision: 'rejected' }, 'PATCH'), reqP()),
  ],
];

beforeEach(() => {
  requirePlatformApiKey.mockReset();
  for (const fn of Object.values(lib)) fn.mockReset();
});

describe('chave recusada → 404 e nada roda', () => {
  it.each(MATRIX)('%s', async (_name, scope, call) => {
    requirePlatformApiKey.mockRejectedValue(
      new ApiError('not_found', 'Not found', 404)
    );
    const res = await call();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
    expect(requirePlatformApiKey.mock.calls[0][1]).toBe(scope);
    for (const fn of Object.values(lib)) expect(fn).not.toHaveBeenCalled();
  });
});

describe('escopo ausente → 403 e nada roda', () => {
  it.each(MATRIX)('%s', async (_name, _scope, call) => {
    requirePlatformApiKey.mockRejectedValue(
      new ApiError('forbidden', 'missing scope', 403)
    );
    const res = await call();
    expect(res.status).toBe(403);
    for (const fn of Object.values(lib)) expect(fn).not.toHaveBeenCalled();
  });
});

describe('com chave válida', () => {
  beforeEach(() => {
    requirePlatformApiKey.mockResolvedValue(KEY);
    lib.refuseOwnAccount.mockResolvedValue(null);
  });

  it('GET /accounts/{id}: membros sem e-mail e sem nome', async () => {
    lib.getAccountDetail.mockResolvedValue({
      accountId: ACCOUNT,
      accountName: 'Loja',
      members: [
        {
          userId: 'u1',
          fullName: 'Ana Cliente',
          email: 'ana@loja.com',
          role: 'owner',
          blockedAt: null,
        },
      ],
    });
    lib.getAccountPlan.mockResolvedValue({
      usage: { contacts: 3 },
      quotasEnforced: true,
    });
    const res = await getAccount(get(), acc());
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('ana@loja.com');
    expect(text).not.toContain('Ana Cliente');
    expect(JSON.parse(text).data.members).toEqual([
      { userId: 'u1', role: 'owner', blockedAt: null, isPlatformOwner: false },
    ]);
    expect(lib.getAccountDetail).toHaveBeenCalledWith(DB, ACCOUNT);
  });

  it('id fora do formato → 404 sem consultar', async () => {
    const res = await getAccount(get(), {
      params: Promise.resolve({ accountId: '1; drop' }),
    });
    expect(res.status).toBe(404);
    expect(lib.getAccountDetail).not.toHaveBeenCalled();
  });

  it('block: guarda A-17 recusa a própria conta e nada é bloqueado', async () => {
    lib.refuseOwnAccount.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'self_account',
      error:
        'A platform owner cannot act on their own account through the platform API',
    });
    const res = await postBlock(json({ reason: 'x' }), acc());
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('self_account');
    expect(lib.blockAccount).not.toHaveBeenCalled();
  });

  it('block: mesma blockAccount do console, com o ator da chave', async () => {
    lib.blockAccount.mockResolvedValue({ ok: true });
    const res = await postBlock(json({ reason: '  inadimplente ' }), acc());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { blocked: true } });
    expect(lib.refuseOwnAccount).toHaveBeenCalledWith(DB, KEY, ACCOUNT);
    expect(lib.blockAccount).toHaveBeenCalledWith(
      DB,
      { actor: KEY.actor },
      ACCOUNT,
      'inadimplente'
    );
  });

  it('unblock: sem guarda A-17 (como no console), com o ator da chave', async () => {
    lib.unblockAccount.mockResolvedValue({ ok: true });
    const res = await postUnblock(json({}), acc());
    expect(res.status).toBe(200);
    expect(lib.refuseOwnAccount).not.toHaveBeenCalled();
    expect(lib.unblockAccount).toHaveBeenCalledWith(
      DB,
      { actor: KEY.actor },
      ACCOUNT
    );
  });

  it('plan: guarda + changeAccountPlanFromBody com o ator da chave', async () => {
    lib.changeAccountPlanFromBody.mockResolvedValue({
      ok: true,
      accountPlan: { accountId: ACCOUNT },
    });
    const res = await putPlan(json({ planCode: 'pro' }, 'PUT'), acc());
    expect(res.status).toBe(200);
    expect(lib.refuseOwnAccount).toHaveBeenCalled();
    expect(lib.changeAccountPlanFromBody).toHaveBeenCalledWith(DB, {
      accountId: ACCOUNT,
      actor: KEY.actor,
      body: { planCode: 'pro' },
    });
  });

  it('plan: falha de negócio vira o envelope de erro', async () => {
    lib.changeAccountPlanFromBody.mockResolvedValue({
      ok: false,
      status: 404,
      code: 'plan_not_found',
      error: 'Plan not found',
    });
    const res = await putPlan(json({ planCode: 'x' }, 'PUT'), acc());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'plan_not_found', message: 'Plan not found' },
    });
  });

  it('period-end e payments: guarda + função do console com o ator da chave', async () => {
    lib.changePlanPeriodEnd.mockResolvedValue({
      ok: true,
      data: { status: 'active' },
    });
    lib.recordManualPayment.mockResolvedValue({
      ok: true,
      data: { status: 'already_applied' },
    });
    await putPeriodEnd(json({ date: '2027-01-10' }, 'PUT'), acc());
    await postPayment(json({ paymentRef: 'pix-1' }), acc());
    expect(lib.refuseOwnAccount).toHaveBeenCalledTimes(2);
    expect(lib.changePlanPeriodEnd.mock.calls[0][1]).toMatchObject({
      accountId: ACCOUNT,
      actor: KEY.actor,
      body: { date: '2027-01-10' },
    });
    expect(lib.recordManualPayment.mock.calls[0][1]).toMatchObject({
      accountId: ACCOUNT,
      actor: KEY.actor,
      body: { paymentRef: 'pix-1' },
    });
  });

  it('PATCH /requests/{id} aprovando: guarda A-17 na conta da solicitação', async () => {
    lib.getPlanRequest.mockResolvedValue({
      ok: true,
      request: { id: REQUEST, account_id: ACCOUNT },
    });
    lib.refuseOwnAccount.mockResolvedValue({
      ok: false,
      status: 400,
      code: 'self_account',
      error: 'no',
    });
    const res = await patchRequest(
      json({ decision: 'approved' }, 'PATCH'),
      reqP()
    );
    expect(res.status).toBe(400);
    expect(lib.refuseOwnAccount).toHaveBeenCalledWith(DB, KEY, ACCOUNT);
    expect(lib.resolvePlanRequest).not.toHaveBeenCalled();
  });

  it('PATCH /requests/{id} recusando: sem guarda, resolve com o ator da chave', async () => {
    lib.resolvePlanRequest.mockResolvedValue({
      ok: true,
      request: { id: REQUEST },
    });
    const res = await patchRequest(
      json({ decision: 'rejected', note: 'n' }, 'PATCH'),
      reqP()
    );
    expect(res.status).toBe(200);
    expect(lib.refuseOwnAccount).not.toHaveBeenCalled();
    expect(lib.resolvePlanRequest).toHaveBeenCalledWith(DB, {
      id: REQUEST,
      decision: 'rejected',
      note: 'n',
      actor: KEY.actor,
    });
  });

  it('PATCH /requests/{id} sem decision → 400', async () => {
    const res = await patchRequest(json({}, 'PATCH'), reqP());
    expect(res.status).toBe(400);
    expect(lib.resolvePlanRequest).not.toHaveBeenCalled();
  });

  it('GET /requests com status inválido → 400', async () => {
    const res = await getRequests(get('?status=xyz'), none);
    expect(res.status).toBe(400);
    expect(lib.listPlanRequests).not.toHaveBeenCalled();
  });

  it('GET /audit: filtros validados e envelope de lista', async () => {
    lib.listPlatformAudit.mockResolvedValue({
      ok: true,
      items: [{ id: 'a' }],
      nextCursor: null,
    });
    const bad = await getAudit(get('?accountId=nao-uuid'), none);
    expect(bad.status).toBe(400);
    const res = await getAudit(
      get(`?accountId=${ACCOUNT}&action=plan.change&limit=5`),
      none
    );
    expect(await res.json()).toEqual({
      data: [{ id: 'a' }],
      meta: { next_cursor: null },
    });
    expect(lib.listPlatformAudit).toHaveBeenCalledWith(DB, {
      accountId: ACCOUNT,
      action: 'plan.change',
      limit: 5,
      cursor: null,
    });
  });
});
