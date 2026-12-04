import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { getFlowTemplate } from '@/lib/flows/templates';

// ---------------------------------------------------------------------------
// Regressão das rotas internas de fluxo (SPEC 090 F6, parte A).
//
// Escrito ANTES da extração para `src/lib/flows/service.ts` e rodado contra
// o código antigo: fixa o JSON e o status de cada rota, para a refatoração
// provar que não mudou nada visível ao painel. O `PUT` tem teste próprio
// (`[id]/route.test.ts`, escopo de canal).
//
// Dois clientes sobre a MESMA tabela em memória:
//   * sessão — simula a RLS: só enxerga linhas da conta `acct-1`;
//   * admin (service_role) — enxerga tudo; um filtro por conta esquecido
//     aparece no teste como linha da outra conta tocada.
// ---------------------------------------------------------------------------

const ACCT = 'acct-1';
const OTHER = 'acct-2';

const h = vi.hoisted(() => ({
  state: {
    seed: {} as Record<string, Record<string, unknown>[]>,
    user: { id: 'user-1' } as { id: string } | null,
    role: 'agent' as 'owner' | 'admin' | 'agent' | 'viewer',
    adminFailOn: [] as string[],
  },
}));

/** A visão da sessão: a RLS da 017/039 reduzida ao que importa aqui. */
function sessionView(): Record<string, Row[]> {
  const s = h.state.seed;
  const flows = (s.flows ?? []).filter((f) => f.account_id === ACCT);
  const flowIds = new Set(flows.map((f) => f.id));
  const runs = (s.flow_runs ?? []).filter((r) => r.account_id === ACCT);
  const runIds = new Set(runs.map((r) => r.id));
  return {
    ...s,
    flows,
    flow_nodes: (s.flow_nodes ?? []).filter((n) => flowIds.has(n.flow_id)),
    flow_runs: runs,
    flow_run_events: (s.flow_run_events ?? []).filter((e) =>
      runIds.has(e.flow_run_id)
    ),
  };
}

function sessionClient() {
  const { db } = fakeDb(sessionView());
  return Object.assign(db, {
    auth: {
      getUser: async () => ({ data: { user: h.state.user }, error: null }),
    },
  });
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => sessionClient(),
}));

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => fakeDb(h.state.seed, { failOn: h.state.adminFailOn }).db,
}));

vi.mock('@/lib/activity/record', () => ({
  recordActivity: vi.fn(async () => {}),
}));

vi.mock('@/lib/auth/account', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/auth/account')>(
      '@/lib/auth/account'
    );
  const { hasMinRole } =
    await vi.importActual<typeof import('@/lib/auth/roles')>(
      '@/lib/auth/roles'
    );
  const current = async () => {
    if (!h.state.user) throw new actual.UnauthorizedError();
    return {
      supabase: sessionClient(),
      userId: h.state.user.id,
      accountId: ACCT,
      role: h.state.role,
      account: { id: ACCT, name: 'Conta 1' },
    };
  };
  return {
    ...actual,
    getCurrentAccount: vi.fn(current),
    requireRole: vi.fn(async (min: 'owner' | 'admin' | 'agent' | 'viewer') => {
      const ctx = await current();
      if (!hasMinRole(ctx.role, min)) {
        throw new actual.ForbiddenError(
          `This action requires the '${min}' role or higher`
        );
      }
      return ctx;
    }),
  };
});

import { recordActivity } from '@/lib/activity/record';

import { GET as listFlows, POST as createFlow } from './route';
import { GET as getFlow, DELETE as deleteFlow } from './[id]/route';
import { POST as activateFlow } from './[id]/activate/route';
import { GET as listRuns } from './[id]/runs/route';
import { GET as listTemplates } from './templates/route';

const params = (id: string) => ({ params: Promise.resolve({ id }) });

function jsonRequest(url: string, method: string, body?: unknown): Request {
  return new Request(`http://x${url}`, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function rawRequest(url: string, method: string, body: string): Request {
  return new Request(`http://x${url}`, { method, body });
}

function flowRow(over: Row = {}): Row {
  return {
    id: 'flow-1',
    account_id: ACCT,
    user_id: 'user-1',
    name: 'Boas-vindas',
    description: null,
    status: 'draft',
    trigger_type: 'keyword',
    trigger_config: { keywords: ['oi'] },
    entry_node_id: null,
    channel_id: null,
    fallback_policy: {},
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...over,
  };
}

/** Fluxo válido para ativar: o modelo `welcome_menu`, com os nós. */
function seedValidFlow(id: string, over: Row = {}) {
  const t = getFlowTemplate('welcome_menu')!;
  h.state.seed.flows.push(
    flowRow({
      id,
      name: t.name,
      trigger_type: t.trigger_type,
      trigger_config: t.trigger_config,
      entry_node_id: t.entry_node_id,
      ...over,
    })
  );
  for (const n of t.nodes) {
    h.state.seed.flow_nodes.push({
      id: `${id}-${n.node_key}`,
      flow_id: id,
      node_key: n.node_key,
      node_type: n.node_type,
      config: n.config,
      position_x: 0,
      position_y: 0,
      created_at: '2026-12-01T10:00:00Z',
    });
  }
}

beforeEach(() => {
  h.state.user = { id: 'user-1' };
  h.state.role = 'agent';
  h.state.adminFailOn = [];
  h.state.seed = {
    profiles: [{ user_id: 'user-1', account_id: ACCT }],
    channels: [
      {
        id: 'ch-1',
        account_id: ACCT,
        type: 'whatsapp_cloud',
        status: 'connected',
      },
      {
        id: 'ch-other',
        account_id: OTHER,
        type: 'whatsapp_cloud',
        status: 'connected',
      },
    ],
    flows: [
      flowRow(),
      flowRow({ id: 'flow-other', account_id: OTHER, user_id: 'user-9' }),
    ],
    flow_nodes: [
      {
        id: 'n-1',
        flow_id: 'flow-1',
        node_key: 'start',
        node_type: 'start',
        config: {},
        position_x: 0,
        position_y: 0,
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        id: 'n-other',
        flow_id: 'flow-other',
        node_key: 'start',
        node_type: 'start',
        config: {},
        position_x: 0,
        position_y: 0,
        created_at: '2026-12-01T10:00:00Z',
      },
    ],
    flow_runs: [],
    flow_run_events: [],
  };
});

// ---------------------------------------------------------------------------
describe('GET /api/flows', () => {
  it('sem sessão: 401 { error: Unauthorized }', async () => {
    h.state.user = null;
    const res = await listFlows();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('lista só os fluxos da conta, em { flows }', async () => {
    const res = await listFlows();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['flows']);
    expect(body.flows.map((f: Row) => f.id)).toEqual(['flow-1']);
  });

  it('viewer também lê', async () => {
    h.state.role = 'viewer';
    const res = await listFlows();
    expect(res.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe('POST /api/flows', () => {
  it('viewer: 403 com a mensagem do papel', async () => {
    h.state.role = 'viewer';
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { name: 'X' })
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "This action requires the 'agent' role or higher",
    });
  });

  it('JSON inválido: 400 { error: Invalid JSON }', async () => {
    const res = await createFlow(rawRequest('/api/flows', 'POST', '{nope'));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'Invalid JSON' });
  });

  it('sem nome: 400 { error: name is required }', async () => {
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { name: '   ' })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'name is required' });
  });

  it('cria rascunho vazio: 201 { flow } com conta, autor e padrões', async () => {
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { name: '  Novo  ' })
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['flow']);
    expect(body.flow).toMatchObject({
      account_id: ACCT,
      user_id: 'user-1',
      name: 'Novo',
      description: null,
      status: 'draft',
      trigger_type: 'keyword',
      trigger_config: {},
      channel_id: null,
    });
    expect(h.state.seed.flows).toHaveLength(3);
  });

  it('respeita trigger_type, trigger_config, description e canal da conta', async () => {
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', {
        name: 'Manual',
        description: 'd',
        trigger_type: 'manual',
        trigger_config: { a: 1 },
        channel_id: 'ch-1',
      })
    );
    expect(res.status).toBe(201);
    expect((await res.json()).flow).toMatchObject({
      description: 'd',
      trigger_type: 'manual',
      trigger_config: { a: 1 },
      channel_id: 'ch-1',
    });
  });

  it('canal de outra conta: 400 channel_not_in_account, nada gravado', async () => {
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { name: 'X', channel_id: 'ch-other' })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'channel not found in this account',
      code: 'channel_not_in_account',
    });
    expect(h.state.seed.flows).toHaveLength(2);
  });

  it('leitura do canal falha: 503 channel_lookup_failed', async () => {
    h.state.adminFailOn = ['channels'];
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { name: 'X', channel_id: 'ch-1' })
    );
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: 'could not verify the selected channel — try again',
      code: 'channel_lookup_failed',
    });
  });

  it('o canal é conferido antes do nome (ordem das recusas)', async () => {
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { channel_id: 'ch-other' })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('channel_not_in_account');
  });

  it('modelo desconhecido: 400 com o slug na mensagem', async () => {
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { template_slug: 'nao_existe' })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'Unknown template_slug "nao_existe"',
    });
  });

  it.each(['constructor', '__proto__', 'toString'])(
    'template_slug "%s" (protótipo): 400, não 500 (Q-21)',
    async (slug) => {
      const res = await createFlow(
        jsonRequest('/api/flows', 'POST', { template_slug: slug })
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: `Unknown template_slug "${slug}"`,
      });
    }
  );

  it('clona o modelo: 201 { flow } com os nós do modelo', async () => {
    const t = getFlowTemplate('welcome_menu')!;
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { template_slug: 'welcome_menu' })
    );
    expect(res.status).toBe(201);
    const { flow } = await res.json();
    expect(flow).toMatchObject({
      account_id: ACCT,
      user_id: 'user-1',
      name: t.name,
      description: t.description,
      status: 'draft',
      trigger_type: t.trigger_type,
      entry_node_id: t.entry_node_id,
      channel_id: null,
    });
    const nodes = h.state.seed.flow_nodes.filter((n) => n.flow_id === flow.id);
    expect(nodes.map((n) => n.node_key)).toEqual(
      t.nodes.map((n) => n.node_key)
    );
  });

  it('modelo com nome no corpo usa o nome (aparado)', async () => {
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', {
        template_slug: 'faq_bot',
        name: '  Meu FAQ ',
      })
    );
    expect((await res.json()).flow.name).toBe('Meu FAQ');
  });

  it('falha ao gravar os nós do modelo: 500 e o fluxo é desfeito', async () => {
    h.state.adminFailOn = ['flow_nodes'];
    const res = await createFlow(
      jsonRequest('/api/flows', 'POST', { template_slug: 'welcome_menu' })
    );
    expect(res.status).toBe(500);
    expect(typeof (await res.json()).error).toBe('string');
    expect(h.state.seed.flows.map((f) => f.id)).toEqual([
      'flow-1',
      'flow-other',
    ]);
  });
});

// ---------------------------------------------------------------------------
describe('GET /api/flows/[id]', () => {
  it('sem sessão: 401', async () => {
    h.state.user = null;
    const res = await getFlow(
      jsonRequest('/api/flows/flow-1', 'GET'),
      params('flow-1')
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('devolve { flow, nodes } da conta', async () => {
    const res = await getFlow(
      jsonRequest('/api/flows/flow-1', 'GET'),
      params('flow-1')
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['flow', 'nodes']);
    expect(body.flow.id).toBe('flow-1');
    expect(body.nodes.map((n: Row) => n.id)).toEqual(['n-1']);
  });

  it('fluxo de outra conta: 404 { error: Not found }', async () => {
    const res = await getFlow(
      jsonRequest('/api/flows/flow-other', 'GET'),
      params('flow-other')
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
  });
});

// ---------------------------------------------------------------------------
describe('DELETE /api/flows/[id]', () => {
  it('viewer: 403', async () => {
    h.state.role = 'viewer';
    const res = await deleteFlow(
      jsonRequest('/api/flows/flow-1', 'DELETE'),
      params('flow-1')
    );
    expect(res.status).toBe(403);
    expect(h.state.seed.flows).toHaveLength(2);
  });

  it('apaga o fluxo da conta: 200 { ok: true }', async () => {
    const res = await deleteFlow(
      jsonRequest('/api/flows/flow-1', 'DELETE'),
      params('flow-1')
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(h.state.seed.flows.map((f) => f.id)).toEqual(['flow-other']);
  });

  it('fluxo de outra conta: 404 e nada apagado', async () => {
    const res = await deleteFlow(
      jsonRequest('/api/flows/flow-other', 'DELETE'),
      params('flow-other')
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
    expect(h.state.seed.flows).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
describe('POST /api/flows/[id]/activate', () => {
  const activate = (id: string, body: unknown) =>
    activateFlow(
      jsonRequest(`/api/flows/${id}/activate`, 'POST', body),
      params(id)
    );

  it('viewer: 403', async () => {
    h.state.role = 'viewer';
    const res = await activate('flow-1', { status: 'draft' });
    expect(res.status).toBe(403);
  });

  it('status inválido: 400 com a mensagem de hoje', async () => {
    const res = await activate('flow-1', { status: 'paused' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "status must be one of 'draft' | 'active' | 'archived'",
    });
  });

  it('o status é conferido antes da posse (400 mesmo em fluxo alheio)', async () => {
    const res = await activate('flow-other', {});
    expect(res.status).toBe(400);
  });

  it('fluxo de outra conta: 404 e nada mudou', async () => {
    const res = await activate('flow-other', { status: 'archived' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
    expect(h.state.seed.flows.find((f) => f.id === 'flow-other')?.status).toBe(
      'draft'
    );
  });

  it('grafo inválido: 422 com issues, fluxo continua rascunho', async () => {
    const res = await activate('flow-1', { status: 'active' });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe(
      'Cannot activate flow — fix the issues below first.'
    );
    expect(Array.isArray(body.issues)).toBe(true);
    expect(body.issues.length).toBeGreaterThan(0);
    expect(body.issues[0]).toHaveProperty('severity');
    expect(h.state.seed.flows.find((f) => f.id === 'flow-1')?.status).toBe(
      'draft'
    );
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('ativa fluxo válido: 200 { flow } e registra flow.activated', async () => {
    seedValidFlow('flow-ok');
    const res = await activate('flow-ok', { status: 'active' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['flow']);
    expect(body.flow).toMatchObject({ id: 'flow-ok', status: 'active' });
    expect(recordActivity).toHaveBeenCalledTimes(1);
    expect(vi.mocked(recordActivity).mock.calls[0][1]).toMatchObject({
      accountId: ACCT,
      resourceType: 'flow',
      action: 'flow.activated',
      resourceId: 'flow-ok',
      resourceLabel: getFlowTemplate('welcome_menu')!.name,
      actor: { kind: 'user', userId: 'user-1' },
      metadata: { status: 'active' },
    });
  });

  it('canal escolhido de outra conta: 400 channel_not_in_account', async () => {
    seedValidFlow('flow-ok', { channel_id: 'ch-other' });
    const res = await activate('flow-ok', { status: 'active' });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('channel_not_in_account');
  });

  it('canal desativado: 422 com issue em channel_id', async () => {
    h.state.seed.channels[0].status = 'disabled';
    seedValidFlow('flow-ok', { channel_id: 'ch-1' });
    const res = await activate('flow-ok', { status: 'active' });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.issues.map((i: Row) => i.field)).toContain('channel_id');
  });

  it('rascunho/arquivo sem validar e com flow.deactivated', async () => {
    const res = await activate('flow-1', { status: 'archived' });
    expect(res.status).toBe(200);
    expect((await res.json()).flow).toMatchObject({
      id: 'flow-1',
      status: 'archived',
    });
    expect(vi.mocked(recordActivity).mock.calls[0][1]).toMatchObject({
      action: 'flow.deactivated',
      metadata: { status: 'archived' },
    });
  });
});

// ---------------------------------------------------------------------------
describe('GET /api/flows/[id]/runs', () => {
  beforeEach(() => {
    h.state.seed.flow_runs = [
      {
        id: 'run-1',
        flow_id: 'flow-1',
        account_id: ACCT,
        status: 'completed',
        current_node_key: null,
        started_at: '2026-12-01T10:00:00Z',
        last_advanced_at: '2026-12-01T10:01:00Z',
        ended_at: '2026-12-01T10:02:00Z',
        end_reason: 'completed',
        vars: {},
        reprompt_count: 0,
        contact: { id: 'c-1', name: 'Ana', phone: '+5511999990000' },
      },
      {
        id: 'run-other',
        flow_id: 'flow-other',
        account_id: OTHER,
        status: 'active',
      },
    ];
    h.state.seed.flow_run_events = [
      {
        flow_run_id: 'run-1',
        event_type: 'node_entered',
        node_key: 'start',
        payload: {},
        created_at: '2026-12-01T10:00:00Z',
      },
      {
        flow_run_id: 'run-other',
        event_type: 'node_entered',
        node_key: 'start',
        payload: {},
        created_at: '2026-12-01T10:00:00Z',
      },
    ];
  });

  it('sem sessão: 401', async () => {
    h.state.user = null;
    const res = await listRuns(
      jsonRequest('/api/flows/flow-1/runs', 'GET'),
      params('flow-1')
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('fluxo de outra conta: 404', async () => {
    const res = await listRuns(
      jsonRequest('/api/flows/flow-other/runs', 'GET'),
      params('flow-other')
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
  });

  it('devolve { flow: { id, name }, runs, events } só do fluxo', async () => {
    const res = await listRuns(
      jsonRequest('/api/flows/flow-1/runs', 'GET'),
      params('flow-1')
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Object.keys(body)).toEqual(['flow', 'runs', 'events']);
    expect(body.flow).toMatchObject({ id: 'flow-1', name: 'Boas-vindas' });
    expect(body.runs.map((r: Row) => r.id)).toEqual(['run-1']);
    expect(body.events).toEqual([
      {
        flow_run_id: 'run-1',
        event_type: 'node_entered',
        node_key: 'start',
        payload: {},
        created_at: '2026-12-01T10:00:00Z',
      },
    ]);
  });

  it('sem execuções: events vazio', async () => {
    h.state.seed.flow_runs = [];
    const res = await listRuns(
      jsonRequest('/api/flows/flow-1/runs', 'GET'),
      params('flow-1')
    );
    expect(await res.json()).toMatchObject({ runs: [], events: [] });
  });
});

// ---------------------------------------------------------------------------
describe('GET /api/flows/templates', () => {
  it('sem sessão: 401', async () => {
    h.state.user = null;
    const res = await listTemplates();
    expect(res.status).toBe(401);
  });

  it('galeria rasa: slug, nome, descrição, ícone, gatilho e nº de nós', async () => {
    const res = await listTemplates();
    expect(res.status).toBe(200);
    const { templates } = await res.json();
    expect(templates.length).toBeGreaterThan(0);
    const t = getFlowTemplate(templates[0].slug)!;
    expect(templates[0]).toEqual({
      slug: t.slug,
      name: t.name,
      description: t.description,
      icon: t.icon,
      trigger_type: t.trigger_type,
      node_count: t.nodes.length,
    });
  });
});
