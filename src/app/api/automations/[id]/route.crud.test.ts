import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

// ---------------------------------------------------------------------------
// Regressão de `GET`, `DELETE` e casos de borda do `PATCH` em
// `/api/automations/[id]` (SPEC 090 F5, parte A). Escrito ANTES da
// extração para `src/lib/automations/service.ts` e rodado contra o código
// antigo. O `route.test.ts` ao lado cobre a reativação da 075 e o feed;
// este cobre o JSON e o status que a UI lê, com o `fakeDb` de DUAS contas
// (os `.eq()` valem: esquecer o filtro de conta aparece aqui).
// ---------------------------------------------------------------------------

const A = 'acct-a';
const B = 'acct-b';

const h = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock('@/lib/auth/account', () => {
  const ctx = { accountId: 'acct-a', userId: 'user-1', role: 'agent' };
  return {
    requireRole: vi.fn(async () => ctx),
    getCurrentAccount: vi.fn(async () => ctx),
    toErrorResponse: vi.fn((err: { message?: string; status?: number }) =>
      NextResponse.json(
        { error: err?.message ?? 'Internal server error' },
        { status: err?.status ?? 500 }
      )
    ),
  };
});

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

import { DELETE, GET, PATCH } from './route';

let admin: ReturnType<typeof fakeDb>;

function seed(): Record<string, Row[]> {
  return {
    automations: [
      {
        id: 'auto-a',
        account_id: A,
        user_id: 'user-1',
        name: 'Da A',
        description: null,
        is_active: false,
        trigger_type: 'new_message_received',
        trigger_config: {},
        channel_id: null,
      },
      {
        id: 'auto-b',
        account_id: B,
        user_id: 'user-9',
        name: 'Da B',
        description: null,
        is_active: false,
        trigger_type: 'new_message_received',
        trigger_config: {},
        channel_id: null,
      },
    ],
    automation_steps: [
      {
        id: 'st-1',
        automation_id: 'auto-a',
        parent_step_id: null,
        branch: null,
        step_type: 'condition',
        step_config: {},
        position: 0,
      },
      {
        id: 'st-2',
        automation_id: 'auto-a',
        parent_step_id: 'st-1',
        branch: 'yes',
        step_type: 'send_message',
        step_config: { text: 'oi' },
        position: 0,
      },
    ],
    channels: [],
  };
}

beforeEach(() => {
  const s = seed();
  admin = fakeDb(s, { rpc: replaceRpcs(s) });
  h.admin = admin.db;
  recordActivity.mockClear();
});

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body?: unknown, raw?: string) =>
  new Request('http://x/api/automations/id', {
    method,
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });

describe('GET /api/automations/[id]', () => {
  it('devolve { automation, steps } com a árvore de passos', async () => {
    const res = await GET(req('GET'), params('auto-a'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['automation', 'steps']);
    expect(body.automation.id).toBe('auto-a');
    expect(body.steps).toEqual([
      {
        id: 'st-1',
        step_type: 'condition',
        step_config: {},
        branches: {
          yes: [
            {
              id: 'st-2',
              step_type: 'send_message',
              step_config: { text: 'oi' },
              branches: { yes: [], no: [] },
            },
          ],
          no: [],
        },
      },
    ]);
  });

  it('automação de outra conta → 404 { error: "Not found" }', async () => {
    const res = await GET(req('GET'), params('auto-b'));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: 'Not found' });
  });
});

describe('DELETE /api/automations/[id]', () => {
  it('apaga a da conta: 200 { ok: true } e atividade deleted com o nome', async () => {
    const res = await DELETE(req('DELETE'), params('auto-a'));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
    expect(admin.tables.automations.map((r) => r.id)).toEqual(['auto-b']);
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: A,
        action: 'automation.deleted',
        resourceId: 'auto-a',
        resourceLabel: 'Da A',
        actor: expect.objectContaining({ kind: 'user', userId: 'user-1' }),
      })
    );
  });

  it('de outra conta: não apaga nada e continua 200 { ok: true } (contrato da UI)', async () => {
    const res = await DELETE(req('DELETE'), params('auto-b'));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
    expect(admin.tables.automations.map((r) => r.id).sort()).toEqual([
      'auto-a',
      'auto-b',
    ]);
  });
});

describe('PATCH /api/automations/[id] — bordas', () => {
  it('JSON inválido → 400 { error: "Invalid JSON" }', async () => {
    const res = await PATCH(req('PATCH', undefined, '{nope'), params('auto-a'));
    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: 'Invalid JSON' });
  });

  it('automação de outra conta → 404, nada gravado', async () => {
    const res = await PATCH(req('PATCH', { name: 'x' }), params('auto-b'));
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: 'Not found' });
    expect(admin.writes).toHaveLength(0);
    expect(admin.tables.automations.find((r) => r.id === 'auto-b')?.name).toBe(
      'Da B'
    );
  });

  it('ativar com configuração inválida → 400 { error, issues }, nada gravado', async () => {
    const res = await PATCH(
      req('PATCH', {
        is_active: true,
        steps: [{ step_type: 'add_tag', step_config: { tag_id: '' } }],
      }),
      params('auto-a')
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(['error', 'issues']);
    expect(body.error).toBe(
      'Cannot keep automation active with invalid configuration'
    );
    expect(admin.writes).toHaveLength(0);
  });

  it('editar nome e passos: 200 { ok: true }, só a linha da conta, passos trocados', async () => {
    const res = await PATCH(
      req('PATCH', {
        name: 'Novo',
        steps: [{ step_type: 'send_message', step_config: { text: 'tchau' } }],
      }),
      params('auto-a')
    );
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ ok: true });
    const rows = admin.tables.automations;
    expect(rows.find((r) => r.id === 'auto-a')?.name).toBe('Novo');
    expect(rows.find((r) => r.id === 'auto-b')?.name).toBe('Da B');
    const steps = admin.tables.automation_steps;
    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      automation_id: 'auto-a',
      step_type: 'send_message',
      step_config: { text: 'tchau' },
    });
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'automation.updated',
        resourceLabel: 'Novo',
        metadata: { fields: ['name'] },
      })
    );
  });

  it('ativar válida → enabled; campos desconhecidos do corpo são ignorados', async () => {
    const res = await PATCH(
      req('PATCH', {
        is_active: true,
        account_id: B,
        user_id: 'intruso',
        steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
      }),
      params('auto-a')
    );
    expect(res.status).toBe(200);
    const row = admin.tables.automations.find((r) => r.id === 'auto-a')!;
    expect(row).toMatchObject({
      is_active: true,
      account_id: A,
      user_id: 'user-1',
    });
    // `enabled` (mudou is_active) e `updated` (trocou os passos), com
    // `fields` sem nenhum campo desconhecido.
    expect(recordActivity).toHaveBeenCalledTimes(2);
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'automation.enabled' })
    );
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'automation.updated',
        metadata: { fields: ['is_active'] },
      })
    );
  });
});
