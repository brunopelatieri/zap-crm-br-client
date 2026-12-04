import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// SPEC 065 §6/§5.5 — PUT /api/flows/[id], escopo de canal.
//
// Achado de code review: ao contrário de `PATCH /api/automations/[id]`, esta
// rota nunca chamava `validateFlowChannel` — um fluxo ATIVO podia ser
// re-escopado para um canal `disabled` sem erro nenhum, e simplesmente parava
// de casar qualquer mensagem em `dispatchInboundToFlows` (filtro exato por
// `channel_id`), sem log, sem diagnóstico. Não havia teste algum desta rota.
//
// Um segundo achado, compartilhado com o de automações: as duas UPDATEs do
// desvio D-8 (desativação do gatilho + reativação manual) não eram uma
// transação. Desde a SPEC 090 Q-12 (migração 114) o PUT inteiro é UMA
// chamada à RPC `flow_nodes_replace_for_account`, que religa o fluxo na
// mesma transação (conferido num Postgres descartável e no
// `scripts/verify-114-atomic-steps-nodes.sql`). Aqui fica o que a rota
// decide: o que vai para a RPC.
// ---------------------------------------------------------------------------

const h = vi.hoisted(() => ({
  state: {
    /** Linha atual de `flows`, lida por `requireOwnership` (RLS) e pelo
     *  `admin` (service-role) — mesma linha, dois clientes. */
    existing: {} as Record<string, unknown>,
    /** Linha de `channels` que a conta tem. */
    channel: null as Record<string, unknown> | null,
    /** Todo UPDATE direto em `flows` (o PUT não faz nenhum: Q-12). */
    updates: [] as Record<string, unknown>[],
    /** Toda chamada de RPC, na ordem. */
    rpcCalls: [] as { name: string; args: Record<string, unknown> }[],
  },
}));

vi.mock('@/lib/auth/account', () => ({
  requireRole: vi.fn(async () => ({ accountId: 'acct-1' })),
  toErrorResponse: vi.fn(),
}));

// requireOwnership usa este cliente (RLS) só para confirmar posse — a
// leitura em si não importa para os testes de canal, que rodam depois.
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { id: 'flow-1' }, error: null }),
        }),
      }),
    }),
  }),
}));

vi.mock('@/lib/flows/admin-client', () => {
  const { state } = h;

  function builder(table: string) {
    let verb = 'select';
    let payload: Record<string, unknown> | null = null;
    let recorded = false;

    const settle = () => {
      if (table === 'flows') {
        if (verb === 'update') {
          if (!recorded) {
            state.updates.push(payload ?? {});
            recorded = true;
          }
          return { data: null, error: null };
        }
        return { data: state.existing, error: null };
      }
      if (table === 'channels') return { data: state.channel, error: null };
      if (table === 'flow_nodes') return { data: [], error: null };
      return { data: null, error: null };
    };

    const b: Record<string, unknown> = {
      select: () => b,
      update: (p: Record<string, unknown>) => (
        (verb = 'update'),
        (payload = p),
        b
      ),
      delete: () => ((verb = 'delete'), b),
      insert: () => ((verb = 'insert'), b),
      eq: () => b,
      order: () => b,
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

import { PUT } from './route';

const CHANNEL = {
  id: 'ch-a',
  account_id: 'acct-1',
  type: 'whatsapp_cloud',
  status: 'connected',
};

const DISABLED_CHANNEL = { ...CHANNEL, id: 'ch-disabled', status: 'disabled' };

function put(body: unknown) {
  return PUT(
    new Request('http://x/api/flows/flow-1', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: 'flow-1' }) }
  );
}

beforeEach(() => {
  h.state.channel = CHANNEL;
  h.state.updates = [];
  h.state.rpcCalls = [];
  h.state.existing = {
    id: 'flow-1',
    account_id: 'acct-1',
    status: 'active',
    channel_id: 'ch-a',
  };
});

describe('PUT — canal desativado não pode manter um fluxo ATIVO (achado de code review)', () => {
  it('recusa com 400 quando o fluxo está ativo e o canal escolhido é disabled', async () => {
    h.state.channel = DISABLED_CHANNEL;

    const res = await put({ channel_id: 'ch-disabled' });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      error: 'Cannot keep flow active with invalid channel',
    });
    // Nada foi gravado — a recusa acontece ANTES da gravação.
    expect(h.state.updates).toHaveLength(0);
    expect(h.state.rpcCalls).toHaveLength(0);
  });

  it('aceita quando o fluxo está ativo e o canal escolhido está saudável', async () => {
    const res = await put({ channel_id: 'ch-a' });

    expect(res.status).toBe(200);
    expect(h.state.rpcCalls).toHaveLength(1);
    expect(h.state.rpcCalls[0].args.p_patch).toEqual({ channel_id: 'ch-a' });
  });

  it('um fluxo em RASCUNHO pode salvar um canal disabled (drafts ficam incompletos)', async () => {
    h.state.existing.status = 'draft';
    h.state.channel = DISABLED_CHANNEL;

    const res = await put({ channel_id: 'ch-disabled' });

    expect(res.status).toBe(200);
    expect(h.state.rpcCalls).toHaveLength(1);
    expect(h.state.rpcCalls[0].args.p_expected_status).toBe('draft');
  });

  it('canal de outra conta (ou inexistente) recusa com 400 e código estável, mesmo em rascunho', async () => {
    h.state.existing.status = 'draft';
    h.state.channel = null;

    const res = await put({ channel_id: 'ch-de-outra-conta' });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toMatchObject({
      code: 'channel_not_in_account',
    });
    expect(h.state.updates).toHaveLength(0);
    expect(h.state.rpcCalls).toHaveLength(0);
  });
});

describe('PUT — voltar para "Todos os números" (SPEC 065 D-8)', () => {
  it('uma chamada só à RPC, com a conta, o status lido e o canal null; nenhum UPDATE direto', async () => {
    const res = await put({ channel_id: null });

    expect(res.status).toBe(200);
    expect(h.state.updates).toHaveLength(0);
    expect(h.state.rpcCalls).toEqual([
      {
        name: 'flow_nodes_replace_for_account',
        args: {
          p_account: 'acct-1',
          p_flow: 'flow-1',
          p_expected_status: 'active',
          p_nodes: null,
          p_patch: { channel_id: null },
          // A rota interna não valida o grafo (P-11 é da v1): só o status.
          p_expected_updated_at: null,
        },
      },
    ]);
  });

  it('o PUT nunca manda status: religar é decisão da RPC, pela linha travada', async () => {
    h.state.existing.status = 'draft';

    await put({ channel_id: null });

    expect(h.state.rpcCalls[0].args.p_patch).toEqual({ channel_id: null });
    expect(h.state.rpcCalls[0].args.p_expected_status).toBe('draft');
  });
});
