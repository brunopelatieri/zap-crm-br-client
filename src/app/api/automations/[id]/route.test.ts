import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// SPEC 065 §6 — PATCH /api/automations/[id], escopo de canal.
//
// Dois achados de code review vivem aqui e em lugar nenhum mais:
//
//   1. o gatilho D-8 da migração 075 desativa toda automação cujo
//      `channel_id` vá de preenchido para NULL — inclusive quando quem
//      fez isso foi o operador escolhendo "Todos os números";
//   2. `channel_id` era copiado CRU do corpo para o UPDATE, então uma
//      string vazia (o `<select value="">` de "Todos os números") ia
//      para o Postgres como uuid inválido.
//
// Os dois só aparecem na rota: o banco é quem desativa, e o valor cru só
// existe aqui. Daí um teste de rota, e não de lib.
//
// SPEC 090 Q-12 (migração 114): a gravação virou UMA chamada à RPC
// `automation_steps_replace_for_account`, e a reativação depois do gatilho
// da 075 acontece dentro dela, na mesma transação (conferida no Postgres
// descartável e no `scripts/verify-114-atomic-steps-nodes.sql`). Aqui fica
// o que a rota decide: o corpo normalizado que vai para a RPC.
// ---------------------------------------------------------------------------

const h = vi.hoisted(() => ({
  state: {
    /** Linha atual de `automations`. */
    existing: {} as Record<string, unknown>,
    /** Linha de `channels` que a conta tem. */
    channel: null as Record<string, unknown> | null,
    /** Todo UPDATE direto em `automations` (deve ficar vazio: Q-12). */
    updates: [] as Record<string, unknown>[],
    /** Toda chamada de RPC, na ordem. */
    rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  },
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({ accountId: 'acct-1', userId: 'user-1' })),
  toErrorResponse: vi.fn(),
}));

const recordActivityMock = vi.fn(async () => undefined);
vi.mock('@/lib/activity/record', () => ({
  recordActivity: (...args: unknown[]) => recordActivityMock(...(args as [])),
}));

vi.mock('@/lib/automations/steps-tree', () => ({
  buildStepRows: vi.fn(() => []),
  loadStepsTree: vi.fn(async () => [
    { step_type: 'send_message', step_config: { text: 'oi' } },
  ]),
}));

vi.mock('@/lib/channels/account-channel-types', () => ({
  loadAccountChannelTypes: vi.fn(async () => ['whatsapp_cloud']),
}));

vi.mock('@/lib/automations/admin-client', () => {
  const { state } = h;

  function builder(table: string) {
    let verb = 'select';
    let payload: Record<string, unknown> | null = null;
    let recorded = false;
    const filters: [string, unknown][] = [];

    const settle = () => {
      if (table === 'automations') {
        if (verb === 'update') {
          // Só registra uma vez por UPDATE (a cadeia pode chamar
          // `settle()` mais de uma vez via `.select()` + `then`).
          if (!recorded) {
            state.updates.push(payload ?? {});
            recorded = true;
          }
          return { data: null, error: null };
        }
        return { data: state.existing, error: null };
      }
      if (table === 'channels') return { data: state.channel, error: null };
      return { data: null, error: null };
    };

    const b: Record<string, unknown> = {
      select: () => b,
      update: (p: Record<string, unknown>) => (
        (verb = 'update'),
        (payload = p),
        b
      ),
      eq: (k: string, v: unknown) => (filters.push([k, v]), b),
      maybeSingle: () => Promise.resolve(settle()),
      single: () => Promise.resolve(settle()),
      then: (onF: (v: unknown) => unknown, onR?: (e: unknown) => unknown) =>
        Promise.resolve(settle()).then(onF, onR),
    };
    return b;
  }

  return {
    supabaseAdmin: () => ({
      from: (t: string) => builder(t),
      rpc: (name: string, args: Record<string, unknown>) => {
        state.rpcCalls.push({ name, args });
        return Promise.resolve({ data: null, error: null });
      },
    }),
  };
});

import { PATCH } from './route';

const CHANNEL = {
  id: 'ch-a',
  account_id: 'acct-1',
  type: 'whatsapp_cloud',
  status: 'connected',
};

function patch(body: unknown) {
  return PATCH(
    new Request('http://x/api/automations/auto-1', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: 'auto-1' }) }
  );
}

beforeEach(() => {
  h.state.channel = CHANNEL;
  h.state.updates = [];
  h.state.rpcCalls = [];
  h.state.existing = {
    id: 'auto-1',
    user_id: 'user-1',
    account_id: 'acct-1',
    name: 'Boas-vindas',
    is_active: true,
    trigger_type: 'new_message_received',
    trigger_config: {},
    channel_id: 'ch-a',
    updated_at: '2026-12-04T12:00:00.000Z',
  };
  recordActivityMock.mockClear();
});

describe('PATCH — SPEC 075 F4: feed de atividade', () => {
  it('is_active: false → automation.disabled, sem automation.updated', async () => {
    await patch({ is_active: false });

    expect(recordActivityMock).toHaveBeenCalledTimes(1);
    expect(recordActivityMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        resourceType: 'automation',
        action: 'automation.disabled',
        resourceId: 'auto-1',
      })
    );
  });

  it('mudar só o nome → automation.updated, sem enabled/disabled', async () => {
    await patch({ name: 'Novo nome' });

    expect(recordActivityMock).toHaveBeenCalledTimes(1);
    expect(recordActivityMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'automation.updated' })
    );
  });

  it('reativação por channel_id: null NÃO conta como automation.enabled', async () => {
    await patch({ channel_id: null });

    // Só `automation.updated` (mudança de canal) — a reativação do
    // gatilho não passou por `update.is_active`.
    expect(recordActivityMock).toHaveBeenCalledTimes(1);
    expect(recordActivityMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'automation.updated' })
    );
  });
});

describe('PATCH — voltar para "Todos os números" (SPEC 065 D-8)', () => {
  // O gatilho da 075 é BEFORE e escreve `NEW.is_active := FALSE`. A rota
  // validou a automação como ATIVA e respondia `{ ok: true }` — ela
  // parava de disparar sem nada dizer por quê. Desde a 114 a RPC religa a
  // automação na MESMA transação (antes: um segundo UPDATE, com trava
  // otimista e janela de corrida entre os dois).
  const rpcPatch = () => h.state.rpcCalls[0]?.args.p_patch;

  it('uma chamada só à RPC, com a conta e o canal null; nenhum UPDATE direto', async () => {
    const res = await patch({ channel_id: null });

    expect(res.status).toBe(200);
    expect(h.state.updates).toHaveLength(0);
    expect(h.state.rpcCalls).toEqual([
      {
        name: 'automation_steps_replace_for_account',
        args: {
          p_account: 'acct-1',
          p_automation: 'auto-1',
          p_steps: null,
          p_patch: { channel_id: null },
          // Q-24: a automação ativa foi validada com o que o servidor
          // leu; a RPC confere, com a linha travada, que nada mudou.
          p_expected_active: true,
          p_expected_updated_at: '2026-12-04T12:00:00.000Z',
        },
      },
    ]);
  });

  it('não manda is_active: quem decide religar é a RPC, pela linha travada', async () => {
    h.state.existing.is_active = false;

    await patch({ channel_id: null });

    expect(rpcPatch()).toEqual({ channel_id: null });
  });

  it('desativar de propósito no mesmo PATCH vai junto para a RPC', async () => {
    await patch({ channel_id: null, is_active: false });

    expect(rpcPatch()).toEqual({ channel_id: null, is_active: false });
  });
});

describe('PATCH — normalização de channel_id (SPEC 065 §6)', () => {
  // O `<select value="">` de "Todos os números". Antes o valor cru ia
  // para o Postgres e voltava 22P02 (500), enquanto a validação já o
  // tinha lido como `null` e deixado passar.
  it('string vazia é gravada como NULL, nunca como ""', async () => {
    const res = await patch({ channel_id: '' });

    expect(res.status).toBe(200);
    const sent = h.state.rpcCalls[0].args.p_patch as Record<string, unknown>;
    expect(sent.channel_id).toBeNull();
    expect(sent.channel_id).not.toBe('');
  });

  it('canal de outra conta (ou inexistente) recusa com 400 e código estável', async () => {
    h.state.channel = null;

    const res = await patch({ channel_id: 'ch-de-outra-conta' });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      code: 'channel_not_in_account',
    });
    expect(h.state.updates).toHaveLength(0);
    expect(h.state.rpcCalls).toHaveLength(0);
  });
});
