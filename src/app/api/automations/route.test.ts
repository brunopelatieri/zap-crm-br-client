import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

// ---------------------------------------------------------------------------
// Regressão de `GET` e `POST /api/automations` (SPEC 090 F5, parte A).
//
// Escrito ANTES de a rota passar a chamar `src/lib/automations/service.ts`
// e rodado contra o código antigo: fixa o JSON e o status que a UI
// (`automation-builder.tsx`, `automations/page.tsx`) lê hoje. O banco é o
// `fakeDb` com DUAS contas, que aplica os `.eq()` de verdade.
//
// O cliente de sessão simula a RLS (só enxerga a conta A); o admin
// (service_role) enxerga as duas — o código tem de filtrar a conta.
// ---------------------------------------------------------------------------

const A = 'acct-a';
const B = 'acct-b';

const h = vi.hoisted(() => ({
  admin: null as unknown,
  session: null as unknown,
  user: { id: 'user-1' } as { id: string } | null,
  requireRoleError: null as unknown,
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => {
    if (h.requireRoleError) throw h.requireRoleError;
    return {
      accountId: 'acct-a',
      userId: 'user-1',
      role: 'agent',
      supabase: h.session,
    };
  }),
  getCurrentAccount: vi.fn(async () => {
    if (!h.user) {
      throw Object.assign(new Error('Unauthorized'), { status: 401 });
    }
    return {
      accountId: 'acct-a',
      userId: 'user-1',
      role: 'agent',
      supabase: h.session,
    };
  }),
  toErrorResponse: vi.fn((err: { message?: string; status?: number }) =>
    NextResponse.json(
      { error: err?.message ?? 'Internal server error' },
      { status: err?.status ?? 500 }
    )
  ),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => h.session),
}));

vi.mock('@/lib/automations/admin-client', () => ({
  supabaseAdmin: () => h.admin,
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

import { GET, POST } from './route';

const CH_A = {
  id: 'ch-a',
  account_id: A,
  type: 'whatsapp_cloud',
  status: 'connected',
};
const CH_B = {
  id: 'ch-b',
  account_id: B,
  type: 'whatsapp_cloud',
  status: 'connected',
};

let admin: ReturnType<typeof fakeDb>;

function seedAdmin(): Record<string, Row[]> {
  return {
    automations: [
      { id: 'auto-a', account_id: A, name: 'Da A', is_active: false },
      { id: 'auto-b', account_id: B, name: 'Da B', is_active: false },
    ],
    automation_steps: [],
    channels: [{ ...CH_A }, { ...CH_B }],
  };
}

function sessionClient(): unknown {
  // RLS simulada: a sessão do usuário da conta A só vê a conta A.
  const fake = fakeDb({
    automations: [{ id: 'auto-a', account_id: A, name: 'Da A' }],
    profiles: [{ user_id: 'user-1', account_id: A }],
    channels: [{ ...CH_A }],
  });
  return {
    ...fake.db,
    from: (fake.db as unknown as { from: unknown }).from,
    auth: { getUser: async () => ({ data: { user: h.user } }) },
  };
}

beforeEach(() => {
  const s = seedAdmin();
  admin = fakeDb(s, { rpc: replaceRpcs(s) });
  h.admin = admin.db;
  h.session = sessionClient();
  h.user = { id: 'user-1' };
  h.requireRoleError = null;
  recordActivity.mockClear();
});

function post(body: unknown, raw?: string) {
  return POST(
    new Request('http://x/api/automations', {
      method: 'POST',
      body: raw ?? JSON.stringify(body),
    })
  );
}

describe('GET /api/automations', () => {
  it('lista só as automações da conta, em { automations }', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['automations']);
    expect(body.automations.map((a: Row) => a.id)).toEqual(['auto-a']);
  });

  it('sem sessão → 401 { error: "Unauthorized" }', async () => {
    h.user = null;
    h.session = sessionClient();
    const res = await GET();
    expect(res.status).toBe(401);
    await expect(res.json()).resolves.toEqual({ error: 'Unauthorized' });
  });
});

describe('POST /api/automations', () => {
  it('cria rascunho: 201 { automation }, conta e autor certos, atividade created', async () => {
    const res = await post({
      name: 'Boas-vindas',
      trigger_type: 'new_message_received',
    });
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['automation']);
    expect(body.automation).toMatchObject({
      name: 'Boas-vindas',
      account_id: A,
      user_id: 'user-1',
      description: null,
      trigger_type: 'new_message_received',
      trigger_config: {},
      channel_id: null,
      is_active: false,
    });
    expect(recordActivity).toHaveBeenCalledTimes(1);
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: A,
        resourceType: 'automation',
        action: 'automation.created',
        resourceId: body.automation.id,
        resourceLabel: 'Boas-vindas',
        channelId: null,
        actor: expect.objectContaining({ kind: 'user', userId: 'user-1' }),
      })
    );
  });

  it('grava os passos em árvore (condição com ramos) ligados à automação nova', async () => {
    const res = await post({
      name: 'Com passos',
      trigger_type: 'new_message_received',
      steps: [
        {
          step_type: 'condition',
          step_config: {},
          branches: {
            yes: [{ step_type: 'send_message', step_config: { text: 'sim' } }],
            no: [{ step_type: 'send_message', step_config: { text: 'não' } }],
          },
        },
      ],
    });
    expect(res.status).toBe(201);
    const { automation } = await res.json();
    const steps = admin.tables.automation_steps;
    expect(steps).toHaveLength(3);
    expect(steps.every((s) => s.automation_id === automation.id)).toBe(true);
    const root = steps.find((s) => s.parent_step_id === null)!;
    expect(root.step_type).toBe('condition');
    expect(
      steps
        .filter((s) => s.parent_step_id === root.id)
        .map((s) => s.branch)
        .sort()
    ).toEqual(['no', 'yes']);
  });

  it('modelo (template) sem passos preenche nome, gatilho e passos', async () => {
    const res = await post({ template: 'welcome_message' });
    expect(res.status).toBe(201);
    const { automation } = await res.json();
    expect(automation.name).toBeTruthy();
    expect(automation.trigger_type).toBeTruthy();
    expect(admin.tables.automation_steps.length).toBeGreaterThan(0);
  });

  it('canal escopado da conta é gravado', async () => {
    const res = await post({
      name: 'Escopada',
      trigger_type: 'new_message_received',
      channel_id: 'ch-a',
    });
    expect(res.status).toBe(201);
    expect((await res.json()).automation.channel_id).toBe('ch-a');
  });

  it('JSON inválido → 400 { error: "Invalid JSON" }', async () => {
    const res = await post(null, '{nope');
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: 'Invalid JSON' });
  });

  it('sem nome ou gatilho → 400 com a mensagem de hoje, nada gravado', async () => {
    const res = await post({ trigger_type: 'new_message_received' });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: 'name and trigger_type are required',
    });
    expect(admin.writes).toHaveLength(0);
  });

  it('canal de outra conta → 400 channel_not_in_account, nada gravado', async () => {
    const res = await post({
      name: 'X',
      trigger_type: 'new_message_received',
      channel_id: 'ch-b',
    });
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({
      error: 'channel not found in this account',
      code: 'channel_not_in_account',
    });
    expect(admin.writes).toHaveLength(0);
  });

  it('ativa e inválida → 400 { error, issues }, nada gravado', async () => {
    const res = await post({
      name: 'Quebrada',
      trigger_type: 'new_message_received',
      is_active: true,
      steps: [{ step_type: 'add_tag', step_config: { tag_id: '' } }],
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(['error', 'issues']);
    expect(body.error).toBe(
      'Cannot activate automation with invalid configuration'
    );
    expect(body.issues.length).toBeGreaterThan(0);
    expect(admin.writes).toHaveLength(0);
  });

  it('ativa e válida → nasce ativa (a rota interna ainda aceita is_active)', async () => {
    const res = await post({
      name: 'Ok',
      trigger_type: 'new_message_received',
      is_active: true,
      steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
    });
    expect(res.status).toBe(201);
    expect((await res.json()).automation.is_active).toBe(true);
  });

  it('papel insuficiente → resposta de toErrorResponse, nada gravado', async () => {
    h.requireRoleError = Object.assign(new Error('Forbidden'), {
      status: 403,
    });
    const res = await post({ name: 'X', trigger_type: 'new_message_received' });
    expect(res.status).toBe(403);
    expect(admin.writes).toHaveLength(0);
  });
});
