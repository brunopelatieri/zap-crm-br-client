import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

// ---------------------------------------------------------------------------
// Regressão de `POST /api/automations/[id]/duplicate` (SPEC 090 F5, parte
// A). Escrito ANTES da extração para o serviço e rodado contra o código
// antigo. `fakeDb` com duas contas: duplicar a de outra conta é 404.
// ---------------------------------------------------------------------------

const A = 'acct-a';
const B = 'acct-b';

const h = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({
    accountId: 'acct-a',
    userId: 'user-1',
    role: 'agent',
  })),
  toErrorResponse: vi.fn((err: { message?: string; status?: number }) =>
    NextResponse.json(
      { error: err?.message ?? 'Internal server error' },
      { status: err?.status ?? 500 }
    )
  ),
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

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { replaceRpcs } from '@/lib/service/test-replace-rpcs';

import { POST } from './route';

let admin: ReturnType<typeof fakeDb>;

function seed(): Record<string, Row[]> {
  return {
    automations: [
      {
        id: 'auto-a',
        account_id: A,
        user_id: 'user-7',
        name: 'Original',
        description: 'desc',
        is_active: true,
        trigger_type: 'keyword_match',
        trigger_config: { keywords: ['oi'] },
        channel_id: 'ch-a',
      },
      {
        id: 'auto-b',
        account_id: B,
        user_id: 'user-9',
        name: 'Da B',
        is_active: false,
        trigger_type: 'new_message_received',
        trigger_config: {},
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
        branch: 'no',
        step_type: 'send_message',
        step_config: { text: 'oi' },
        position: 0,
      },
      {
        id: 'st-9',
        automation_id: 'auto-b',
        parent_step_id: null,
        branch: null,
        step_type: 'send_message',
        step_config: { text: 'b' },
        position: 0,
      },
    ],
  };
}

beforeEach(() => {
  const s = seed();
  admin = fakeDb(s, { rpc: replaceRpcs(s) });
  h.admin = admin.db;
  recordActivity.mockClear();
});

const dup = (id: string) =>
  POST(new Request(`http://x/api/automations/${id}/duplicate`), {
    params: Promise.resolve({ id }),
  });

describe('POST /api/automations/[id]/duplicate', () => {
  it('201 { automation }: cópia inativa, "(Copy)", autor = quem duplicou', async () => {
    const res = await dup('auto-a');
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['automation']);
    expect(body.automation).toMatchObject({
      account_id: A,
      user_id: 'user-1',
      name: 'Original (Copy)',
      description: 'desc',
      trigger_type: 'keyword_match',
      trigger_config: { keywords: ['oi'] },
      is_active: false,
    });
    // SPEC 090 Q-11: a cópia herda o escopo de canal do original.
    expect(body.automation.channel_id).toBe('ch-a');
  });

  it('copia os passos com os pais remapeados para ids novos', async () => {
    const { automation } = await (await dup('auto-a')).json();
    const copied = admin.tables.automation_steps.filter(
      (s) => s.automation_id === automation.id
    );
    expect(copied).toHaveLength(2);
    const root = copied.find((s) => s.parent_step_id === null)!;
    const child = copied.find((s) => s.parent_step_id !== null)!;
    expect(root.id).not.toBe('st-1');
    expect(child.parent_step_id).toBe(root.id);
    expect(child).toMatchObject({ branch: 'no', step_type: 'send_message' });
  });

  it('grava automation.created com duplicated_from', async () => {
    const { automation } = await (await dup('auto-a')).json();
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        accountId: A,
        action: 'automation.created',
        resourceId: automation.id,
        resourceLabel: 'Original (Copy)',
        metadata: { duplicated_from: 'auto-a' },
      })
    );
  });

  it('de outra conta → 404 { error: "Not found" }, nada gravado', async () => {
    const res = await dup('auto-b');
    expect(res.status).toBe(404);
    await expect(res.json()).resolves.toEqual({ error: 'Not found' });
    expect(admin.writes).toHaveLength(0);
  });
});
