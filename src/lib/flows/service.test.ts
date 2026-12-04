import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import {
  replaceRpcs,
  type ReplaceRpcOptions,
} from '@/lib/service/test-replace-rpcs';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

import {
  createFlow,
  deleteFlow,
  FlowValidationError,
  flowTemplateSummaries,
  getFlow,
  listFlowRuns,
  listFlowRunsPage,
  listFlowsPage,
  listFlows,
  saveFlow,
  setFlowStatus,
  toValidationIssue,
} from './service';
import { getFlowTemplate, listFlowTemplates } from './templates';

// ---------------------------------------------------------------------------
// Serviço de fluxos (SPEC 090 F6). O `db` é um service_role simulado: o fake
// aplica os filtros às linhas semeadas e NÃO tem RLS, então um `.eq('account_id')`
// esquecido aparece aqui como linha da outra conta lida ou tocada.
// ---------------------------------------------------------------------------

vi.mock('@/lib/activity/record', () => ({
  recordActivity: vi.fn(async () => {}),
}));

import { recordActivity } from '@/lib/activity/record';

const ACCT = 'acct-1';
const OTHER = 'acct-2';

function flowRow(over: Row = {}): Row {
  return {
    id: 'flow-1',
    account_id: ACCT,
    user_id: 'owner-1',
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

function node(flowId: string, key: string, over: Row = {}): Row {
  return {
    id: `${flowId}-${key}`,
    flow_id: flowId,
    node_key: key,
    node_type: 'start',
    config: {},
    position_x: 0,
    position_y: 0,
    created_at: '2026-12-01T10:00:00Z',
    ...over,
  };
}

/** Nós do modelo `welcome_menu` (grafo válido) para um fluxo. */
function validNodes(flowId: string): Row[] {
  return getFlowTemplate('welcome_menu')!.nodes.map((n) =>
    node(flowId, n.node_key, { node_type: n.node_type, config: n.config })
  );
}

function validFlow(id: string, over: Row = {}): Row {
  const t = getFlowTemplate('welcome_menu')!;
  return flowRow({
    id,
    name: t.name,
    trigger_type: t.trigger_type,
    trigger_config: t.trigger_config,
    entry_node_id: t.entry_node_id,
    ...over,
  });
}

let seed: Record<string, Row[]>;
let fake: ReturnType<typeof fakeDb>;

function apiCtx(over: Partial<ServiceCtx> = {}): ServiceCtx {
  return {
    db: fake.db,
    accountId: ACCT,
    actor: {
      kind: 'api',
      apiKeyId: 'key-1',
      apiKeyName: 'Integração',
      auditUserId: 'owner-1',
    },
    ...over,
  };
}

/** Banco em memória com as RPCs da 114 (Q-12/Q-13) simuladas sobre ele. */
function useDb(
  opts: Parameters<typeof fakeDb>[1] = {},
  rpcOpts: ReplaceRpcOptions = {}
) {
  fake = fakeDb(seed, {
    ...opts,
    rpc: { ...replaceRpcs(seed, rpcOpts), ...opts.rpc },
  });
}

const writesTo = (table: string) =>
  fake.writes.filter((w) => w.table === table);
const callsTo = (table: string) => fake.calls.filter((c) => c.table === table);

async function expectServiceError(
  p: Promise<unknown>,
  code: string,
  status: number
): Promise<ServiceError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(ServiceError);
  expect(err).toMatchObject({ code, status });
  return err as ServiceError;
}

beforeEach(() => {
  seed = {
    channels: [
      {
        id: 'ch-1',
        account_id: ACCT,
        type: 'whatsapp_cloud',
        status: 'connected',
      },
      {
        id: 'ch-off',
        account_id: ACCT,
        type: 'whatsapp_cloud',
        status: 'disabled',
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
      flowRow({ id: 'flow-other', account_id: OTHER, user_id: 'u-9' }),
    ],
    flow_nodes: [node('flow-1', 'start'), node('flow-other', 'start')],
    flow_runs: [],
    flow_run_events: [],
  };
  useDb();
});

// ---------------------------------------------------------------------------
describe('isolamento entre contas (service_role, sem RLS)', () => {
  it('getFlow de outra conta: 404 not_found, sem ler os nós', async () => {
    await expectServiceError(getFlow(apiCtx(), 'flow-other'), 'not_found', 404);
    expect(callsTo('flow_nodes')).toHaveLength(0);
  });

  it('listFlows só traz a conta do ctx', async () => {
    const flows = await listFlows(apiCtx());
    expect(flows.map((f) => f.id)).toEqual(['flow-1']);
  });

  it('saveFlow em fluxo alheio: 404 e nada gravado', async () => {
    await expectServiceError(
      saveFlow(apiCtx(), { id: 'flow-other', body: { name: 'X', nodes: [] } }),
      'not_found',
      404
    );
    expect(fake.writes).toHaveLength(0);
  });

  it('setFlowStatus em fluxo alheio: 404 e nada gravado', async () => {
    await expectServiceError(
      setFlowStatus(apiCtx(), { id: 'flow-other', status: 'archived' }),
      'not_found',
      404
    );
    expect(fake.writes).toHaveLength(0);
  });

  it('deleteFlow em fluxo alheio: 404 e nada apagado', async () => {
    await expectServiceError(
      deleteFlow(apiCtx(), 'flow-other'),
      'not_found',
      404
    );
    expect(seed.flows).toHaveLength(2);
  });

  it('listFlowRuns de fluxo alheio: 404, sem consultar execuções', async () => {
    await expectServiceError(
      listFlowRuns(apiCtx(), { id: 'flow-other' }),
      'not_found',
      404
    );
    expect(callsTo('flow_runs')).toHaveLength(0);
  });

  it('toda escrita em flows filtra account_id', async () => {
    seed.flows[0].status = 'active';
    seed.flows[0].channel_id = 'ch-1';
    await saveFlow(apiCtx(), { id: 'flow-1', body: { channel_id: null } });
    await setFlowStatus(apiCtx(), { id: 'flow-1', status: 'archived' });
    await deleteFlow(apiCtx(), 'flow-1');
    // O PUT grava pela RPC da 114, com a conta do ctx (Q-12).
    expect(fake.rpcCalls).toEqual([
      expect.objectContaining({
        name: 'flow_nodes_replace_for_account',
        args: expect.objectContaining({ p_account: ACCT, p_flow: 'flow-1' }),
      }),
    ]);
    const flowWrites = writesTo('flows');
    expect(flowWrites.length).toBeGreaterThanOrEqual(2);
    for (const w of flowWrites) {
      expect(w.filters).toContainEqual({
        op: 'eq',
        column: 'account_id',
        value: ACCT,
      });
    }
  });
});

// ---------------------------------------------------------------------------
describe('createFlow', () => {
  it('ator api: autor = dono da conta, nasce rascunho', async () => {
    const out = await createFlow(apiCtx(), { name: ' Novo ' });
    expect(out.dryRun).toBe(false);
    if (out.dryRun) return;
    expect(out.value).toMatchObject({
      account_id: ACCT,
      user_id: 'owner-1',
      name: 'Novo',
      status: 'draft',
      trigger_type: 'keyword',
      trigger_config: {},
      channel_id: null,
    });
  });

  it('dry run: devolve o que gravaria e não grava', async () => {
    const out = await createFlow(apiCtx({ dryRun: true }), {
      template_slug: 'faq_bot',
    });
    expect(out.dryRun).toBe(true);
    if (!out.dryRun) return;
    const t = getFlowTemplate('faq_bot')!;
    expect(out.wouldWrite.flow).toMatchObject({
      name: t.name,
      status: 'draft',
      account_id: ACCT,
    });
    expect(out.wouldWrite.nodes).toHaveLength(t.nodes.length);
    expect(fake.writes).toHaveLength(0);
  });

  it('dry run ainda confere o canal (leitura)', async () => {
    await expectServiceError(
      createFlow(apiCtx({ dryRun: true }), {
        name: 'X',
        channel_id: 'ch-other',
      }),
      'channel_not_in_account',
      400
    );
  });

  it('modelo desconhecido: unknown_template 400', async () => {
    await expectServiceError(
      createFlow(apiCtx(), { template_slug: 'nope' }),
      'unknown_template',
      400
    );
  });

  it.each([
    [{ name: 5 }, 'name must be a string'],
    [{ name: 'X', trigger_type: 'cron' }, 'trigger_type must be one of'],
    [{ name: 'X', trigger_config: [] }, 'trigger_config must be an object'],
    [{ name: 'X', channel_id: 3 }, 'channel_id must be a string or null'],
  ])('tipo errado %j: bad_request 400', async (body, msg) => {
    const err = await expectServiceError(
      createFlow(apiCtx(), body),
      'bad_request',
      400
    );
    expect(err.message).toContain(msg);
    expect(fake.writes).toHaveLength(0);
  });

  it('quota do banco vira quota_exceeded 403 com details', async () => {
    const quotaDb = {
      from: (table: string) => {
        const real = fake.db.from(table) as unknown as Record<string, unknown>;
        if (table !== 'flows') return real;
        return {
          ...real,
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: null,
                error: { code: 'P0001', message: 'QUOTA_EXCEEDED:flows:3:3' },
              }),
            }),
          }),
        };
      },
    } as unknown as SupabaseClient;
    const err = await expectServiceError(
      createFlow(apiCtx({ db: quotaDb }), { name: 'X' }),
      'quota_exceeded',
      403
    );
    expect(err.details).toEqual({ metric: 'flows', used: 3, limit: 3 });
  });
});

// ---------------------------------------------------------------------------
describe('saveFlow', () => {
  it('substitui o grafo (nós com flow_id do fluxo da conta) e devolve o estado', async () => {
    const out = await saveFlow(apiCtx(), {
      id: 'flow-1',
      body: {
        name: 'Renomeado',
        nodes: [
          { node_key: 'a', node_type: 'start', config: {} },
          { node_key: 'b', node_type: 'end', config: {}, position_x: 10 },
        ],
      },
    });
    if (out.dryRun) throw new Error('unexpected dry run');
    expect(out.value.flow).toMatchObject({ id: 'flow-1', name: 'Renomeado' });
    expect(out.value.nodes.map((n) => n.node_key)).toEqual(['a', 'b']);
    // O nó da outra conta continua lá.
    expect(seed.flow_nodes.some((n) => n.flow_id === 'flow-other')).toBe(true);
  });

  it('dry run: nada gravado, prévia com o patch e os nós', async () => {
    const out = await saveFlow(apiCtx({ dryRun: true }), {
      id: 'flow-1',
      body: {
        name: 'Y',
        nodes: [{ node_key: 'a', node_type: 'start', config: {} }],
      },
    });
    expect(out.dryRun).toBe(true);
    if (!out.dryRun) return;
    expect(out.wouldWrite.flow).toMatchObject({ id: 'flow-1', name: 'Y' });
    expect(out.wouldWrite.nodes).toEqual([
      {
        node_key: 'a',
        node_type: 'start',
        config: {},
        position_x: 0,
        position_y: 0,
      },
    ]);
    expect(fake.writes).toHaveLength(0);
  });

  it('corpo nulo: Invalid JSON (depois da posse)', async () => {
    await expectServiceError(
      saveFlow(apiCtx(), { id: 'flow-1', body: null }),
      'bad_request',
      400
    );
  });

  it.each([
    [{ nodes: {} }, 'nodes must be an array'],
    [{ nodes: [{ node_type: 'start', config: {} }] }, 'nodes[0].node_key'],
    [{ nodes: [{ node_key: 'a', node_type: 'start' }] }, 'nodes[0].config'],
    [
      {
        nodes: [
          { node_key: 'a', node_type: 'start', config: {}, position_x: 'x' },
        ],
      },
      'nodes[0].position_x',
    ],
    [{ name: '  ' }, 'name cannot be empty'],
  ])('entrada inválida %j: bad_request', async (body, msg) => {
    const err = await expectServiceError(
      saveFlow(apiCtx(), { id: 'flow-1', body }),
      'bad_request',
      400
    );
    expect(err.message).toContain(msg);
    expect(fake.writes).toHaveLength(0);
  });

  describe('P-11 — validateWhenActive', () => {
    const broken = [{ node_key: 'a', node_type: 'send_message', config: {} }];

    it('fluxo ATIVO com grafo quebrado: 422 validation_failed, nada gravado', async () => {
      seed.flows.push(validFlow('flow-on', { status: 'active' }));
      seed.flow_nodes.push(...validNodes('flow-on'));
      const err = await expectServiceError(
        saveFlow(apiCtx(), {
          id: 'flow-on',
          body: { nodes: broken },
          validateWhenActive: true,
        }),
        'validation_failed',
        422
      );
      expect(err).toBeInstanceOf(FlowValidationError);
      const issues = (err.details as { issues: { path: string }[] }).issues;
      expect(issues.length).toBeGreaterThan(0);
      expect(fake.writes).toHaveLength(0);
    });

    it('fluxo ATIVO: valida também o grafo atual quando só o cabeçalho muda', async () => {
      seed.flows.push(validFlow('flow-on', { status: 'active' }));
      seed.flow_nodes.push(...validNodes('flow-on'));
      // entry_node_id que não existe no grafo atual.
      await expectServiceError(
        saveFlow(apiCtx(), {
          id: 'flow-on',
          body: { entry_node_id: 'nao-existe' },
          validateWhenActive: true,
        }),
        'validation_failed',
        422
      );
    });

    it('fluxo ATIVO com grafo válido: grava', async () => {
      seed.flows.push(validFlow('flow-on', { status: 'active' }));
      seed.flow_nodes.push(...validNodes('flow-on'));
      const out = await saveFlow(apiCtx(), {
        id: 'flow-on',
        body: { name: 'Menu novo' },
        validateWhenActive: true,
      });
      expect(out.dryRun).toBe(false);
    });

    it('rascunho aceita grafo incompleto mesmo com a opção', async () => {
      const out = await saveFlow(apiCtx(), {
        id: 'flow-1',
        body: { nodes: broken },
        validateWhenActive: true,
      });
      expect(out.dryRun).toBe(false);
    });

    it('sem a opção (rota interna), fluxo ativo aceita grafo quebrado — comportamento de hoje', async () => {
      seed.flows.push(validFlow('flow-on', { status: 'active' }));
      const out = await saveFlow(apiCtx(), {
        id: 'flow-on',
        body: { nodes: broken },
      });
      expect(out.dryRun).toBe(false);
    });
  });

  it('fluxo ativo + canal desativado: FlowValidationError (400 na interna, 422 na v1)', async () => {
    seed.flows[0].status = 'active';
    const err = await expectServiceError(
      saveFlow(apiCtx(), { id: 'flow-1', body: { channel_id: 'ch-off' } }),
      'validation_failed',
      422
    );
    expect(err).toMatchObject({
      internalStatus: 400,
      internalMessage: 'Cannot keep flow active with invalid channel',
    });
    expect((err.details as { issues: { path: string }[] }).issues).toEqual([
      { path: 'channel_id', message: expect.any(String) },
    ]);
  });
});

// ---------------------------------------------------------------------------
describe('setFlowStatus', () => {
  it('status inválido: 400 antes de ler o fluxo', async () => {
    await expectServiceError(
      setFlowStatus(apiCtx(), { id: 'flow-other', status: 'paused' }),
      'bad_request',
      400
    );
    expect(callsTo('flows')).toHaveLength(0);
  });

  it('ativar fluxo válido grava e registra flow.activated com o ator api', async () => {
    seed.flows.push(validFlow('flow-ok'));
    seed.flow_nodes.push(...validNodes('flow-ok'));
    const out = await setFlowStatus(apiCtx(), {
      id: 'flow-ok',
      status: 'active',
    });
    if (out.dryRun) throw new Error('unexpected dry run');
    expect(out.value.status).toBe('active');
    expect(vi.mocked(recordActivity).mock.calls[0][1]).toMatchObject({
      accountId: ACCT,
      action: 'flow.activated',
      resourceId: 'flow-ok',
      actor: { kind: 'api', keyId: 'key-1', keyName: 'Integração' },
    });
  });

  it('dry run de ativação: valida, não grava, não registra', async () => {
    seed.flows.push(validFlow('flow-ok'));
    seed.flow_nodes.push(...validNodes('flow-ok'));
    const out = await setFlowStatus(apiCtx({ dryRun: true }), {
      id: 'flow-ok',
      status: 'active',
    });
    expect(out.dryRun).toBe(true);
    expect(fake.writes).toHaveLength(0);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('dry run de ativação inválida: lança validation_failed', async () => {
    await expectServiceError(
      setFlowStatus(apiCtx({ dryRun: true }), {
        id: 'flow-1',
        status: 'active',
      }),
      'validation_failed',
      422
    );
  });

  it('fluxo escopado em canal de outra conta: channel_not_in_account', async () => {
    seed.flows.push(validFlow('flow-ok', { channel_id: 'ch-other' }));
    seed.flow_nodes.push(...validNodes('flow-ok'));
    await expectServiceError(
      setFlowStatus(apiCtx(), { id: 'flow-ok', status: 'active' }),
      'channel_not_in_account',
      400
    );
  });

  it('leitura do canal falha: channel_lookup_failed 503', async () => {
    seed.flows.push(validFlow('flow-ok', { channel_id: 'ch-1' }));
    seed.flow_nodes.push(...validNodes('flow-ok'));
    useDb({ failOn: ['channels'] });
    await expectServiceError(
      setFlowStatus(apiCtx(), { id: 'flow-ok', status: 'active' }),
      'channel_lookup_failed',
      503
    );
  });
});

// ---------------------------------------------------------------------------
describe('listFlowRuns', () => {
  it('execuções do fluxo na conta, com os eventos delas', async () => {
    seed.flow_runs = [
      { id: 'r-1', flow_id: 'flow-1', account_id: ACCT, started_at: '1' },
      // Mesmo flow_id com outra conta: não pode vazar.
      { id: 'r-x', flow_id: 'flow-1', account_id: OTHER, started_at: '2' },
    ];
    seed.flow_run_events = [
      {
        flow_run_id: 'r-1',
        event_type: 'e',
        node_key: null,
        payload: {},
        created_at: '1',
      },
      {
        flow_run_id: 'r-x',
        event_type: 'e',
        node_key: null,
        payload: {},
        created_at: '1',
      },
    ];
    const out = await listFlowRuns(apiCtx(), { id: 'flow-1' });
    expect(out.flow).toEqual({ id: 'flow-1', name: 'Boas-vindas' });
    expect(out.runs.map((r) => r.id)).toEqual(['r-1']);
    expect(out.events.map((e) => e.flow_run_id)).toEqual(['r-1']);
  });

  it('falha nos eventos não derruba a lista', async () => {
    seed.flow_runs = [
      { id: 'r-1', flow_id: 'flow-1', account_id: ACCT, started_at: '1' },
    ];
    useDb({ failOn: ['flow_run_events'] });
    const out = await listFlowRuns(apiCtx(), { id: 'flow-1' });
    expect(out.runs).toHaveLength(1);
    expect(out.events).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe('auxiliares', () => {
  it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
    'getFlowTemplate(%s) não acha nada no protótipo (Q-21)',
    (slug) => {
      expect(getFlowTemplate(slug)).toBeNull();
    }
  );

  it('flowTemplateSummaries cobre todos os modelos', () => {
    expect(flowTemplateSummaries().map((t) => t.slug)).toEqual(
      listFlowTemplates().map((t) => t.slug)
    );
  });

  it('toValidationIssue monta o caminho do corpo', () => {
    expect(
      toValidationIssue({
        severity: 'error',
        scope: 'node',
        node_key: 'menu',
        field: 'buttons.0.title',
        message: 'm',
      })
    ).toEqual({ path: 'nodes[menu].buttons.0.title', message: 'm' });
    expect(
      toValidationIssue({
        severity: 'error',
        scope: 'trigger',
        field: 'keywords',
        message: 'm',
      })
    ).toEqual({ path: 'trigger_config.keywords', message: 'm' });
    expect(
      toValidationIssue({
        severity: 'error',
        scope: 'flow',
        field: 'name',
        message: 'm',
      })
    ).toEqual({ path: 'name', message: 'm' });
  });

  it('FlowValidationError põe só os bloqueios em details.issues', () => {
    const err = new FlowValidationError(
      [
        { severity: 'warning', scope: 'flow', message: 'w' },
        { severity: 'error', scope: 'flow', field: 'name', message: 'e' },
      ],
      { internalStatus: 422, internalMessage: 'x' }
    );
    expect(err.details).toEqual({ issues: [{ path: 'name', message: 'e' }] });
    expect(err.flowIssues).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
describe('páginas da v1', () => {
  it('listFlowsPage: só a conta, limite + hasMore, filtro de status', async () => {
    seed.flows.push(flowRow({ id: 'flow-2', status: 'active' }));
    const page = await listFlowsPage(apiCtx(), { limit: 1, cursor: null });
    expect(page.items.map((f) => f.account_id)).toEqual([ACCT]);
    expect(page.hasMore).toBe(true);
    const active = await listFlowsPage(apiCtx(), {
      limit: 10,
      cursor: null,
      status: 'active',
    });
    expect(active.items.map((f) => f.id)).toEqual(['flow-2']);
  });

  it('listFlowRunsPage: fluxo alheio é 404 antes de ler execuções', async () => {
    await expectServiceError(
      listFlowRunsPage(apiCtx(), { id: 'flow-other', limit: 10, cursor: null }),
      'not_found',
      404
    );
    expect(callsTo('flow_runs')).toHaveLength(0);
  });

  it('listFlowRunsPage: filtra flow_id e account_id', async () => {
    seed.flow_runs = [
      { id: 'r-1', flow_id: 'flow-1', account_id: ACCT, started_at: '1' },
      { id: 'r-x', flow_id: 'flow-1', account_id: OTHER, started_at: '2' },
    ];
    const page = await listFlowRunsPage(apiCtx(), {
      id: 'flow-1',
      limit: 10,
      cursor: null,
    });
    expect(page.items.map((r) => r.id)).toEqual(['r-1']);
    expect(page.hasMore).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe('atividade de criar, editar e apagar (só ator api)', () => {
  const userCtx = (): ServiceCtx => ({
    db: fake.db,
    accountId: ACCT,
    actor: { kind: 'user', userId: 'u-1', role: 'agent' },
  });
  const actions = () =>
    vi.mocked(recordActivity).mock.calls.map((c) => c[1].action);

  it('ator api grava flow.created, flow.updated e flow.deleted', async () => {
    const out = await createFlow(apiCtx(), { name: 'Novo' });
    if (out.dryRun) throw new Error('unexpected dry run');
    await saveFlow(apiCtx(), { id: out.value.id, body: { name: 'Outro' } });
    await deleteFlow(apiCtx(), out.value.id);
    expect(actions()).toEqual(['flow.created', 'flow.updated', 'flow.deleted']);
    expect(vi.mocked(recordActivity).mock.calls[1][1]).toMatchObject({
      resourceLabel: 'Outro',
      metadata: { fields: ['name'], nodes_replaced: false },
    });
  });

  it('PUT da api sem mudança nenhuma não registra flow.updated', async () => {
    const out = await createFlow(apiCtx(), { name: 'Novo' });
    if (out.dryRun) throw new Error('unexpected dry run');
    await saveFlow(apiCtx(), { id: out.value.id, body: {} });
    expect(actions()).toEqual(['flow.created']);
  });

  it('clonar modelo pela api registra o slug', async () => {
    await createFlow(apiCtx(), { template_slug: 'faq_bot' });
    expect(vi.mocked(recordActivity).mock.calls[0][1]).toMatchObject({
      action: 'flow.created',
      metadata: { template_slug: 'faq_bot' },
    });
  });

  it('ator user (painel) não grava nenhuma delas — o feed do painel não muda', async () => {
    const out = await createFlow(userCtx(), { name: 'Novo' });
    if (out.dryRun) throw new Error('unexpected dry run');
    await saveFlow(userCtx(), { id: out.value.id, body: { name: 'Outro' } });
    await deleteFlow(userCtx(), out.value.id);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('dry run não grava atividade', async () => {
    await createFlow(apiCtx({ dryRun: true }), { name: 'Novo' });
    await saveFlow(apiCtx({ dryRun: true }), {
      id: 'flow-1',
      body: { name: 'Y' },
    });
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// SPEC 090 Q-12/Q-13 (migração 114). O banco em memória simula a RPC com a
// semântica do SQL (`src/lib/service/test-replace-rpcs.ts`); a trava de
// linha e a reavaliação do WHERE ficam provadas no Postgres descartável e
// no `scripts/verify-114-atomic-steps-nodes.sql`.
// ---------------------------------------------------------------------------

/** Nós que nunca ativam: entrada aponta para um nó que não existe. */
const BROKEN_PUT = {
  entry_node_id: 'nao-existe',
  nodes: [{ node_key: 'x', node_type: 'send_message', config: {} }],
};

/**
 * Roda `hook` (uma requisição concorrente que termina antes) logo antes do
 * PRIMEIRO `update(...).maybeSingle()` em `table` — o momento entre a
 * leitura e a gravação de quem usa o `db` devolvido.
 */
function hookBeforeUpdate(
  table: string,
  hook: () => Promise<unknown>
): ServiceCtx['db'] {
  let fired = false;
  const base = fake.db as unknown as {
    from: (t: string) => Record<string, unknown>;
    rpc: unknown;
  };
  return {
    rpc: base.rpc,
    from: (t: string) => {
      const chain = base.from(t);
      if (t !== table) return chain;
      const update = chain.update as (v: unknown) => Record<string, unknown>;
      chain.update = (v: unknown) => {
        const c = update(v);
        const maybeSingle = c.maybeSingle as () => Promise<unknown>;
        c.maybeSingle = async () => {
          if (!fired) {
            fired = true;
            await hook();
          }
          return maybeSingle();
        };
        return c;
      };
      return chain;
    },
  } as unknown as ServiceCtx['db'];
}

/** Roda `hook` antes da PRIMEIRA chamada de RPC de quem usa o `db`. */
function hookBeforeRpc(hook: () => Promise<unknown>): ServiceCtx['db'] {
  let fired = false;
  const base = fake.db as unknown as {
    from: unknown;
    rpc: (n: string, a: Record<string, unknown>) => Promise<unknown>;
  };
  return {
    from: base.from,
    rpc: async (name: string, args: Record<string, unknown>) => {
      if (!fired) {
        fired = true;
        await hook();
      }
      return base.rpc(name, args);
    },
  } as unknown as ServiceCtx['db'];
}

const flowById = (id: string) => seed.flows.find((f) => f.id === id)!;
const nodeKeys = (id: string) =>
  seed.flow_nodes.filter((n) => n.flow_id === id).map((n) => n.node_key);

describe('Q-13 — PUT com grafo inválido × ativação', () => {
  beforeEach(() => {
    seed.flows.push(validFlow('flow-ok'));
    seed.flow_nodes.push(...validNodes('flow-ok'));
    useDb();
  });

  it('ordem 1: a ativação leu o grafo válido, o PUT gravou antes dela → 409 invalid_state, fluxo segue rascunho', async () => {
    const db = hookBeforeUpdate('flows', () =>
      saveFlow(apiCtx(), {
        id: 'flow-ok',
        body: BROKEN_PUT,
        validateWhenActive: true,
      })
    );
    const err = await expectServiceError(
      setFlowStatus(apiCtx({ db }), { id: 'flow-ok', status: 'active' }),
      'invalid_state',
      409
    );
    expect(err.details).toEqual({ status: 'draft', reason: 'modified' });
    expect(flowById('flow-ok')).toMatchObject({
      status: 'draft',
      entry_node_id: 'nao-existe',
    });
    expect(nodeKeys('flow-ok')).toEqual(['x']);
    expect(
      vi
        .mocked(recordActivity)
        .mock.calls.some((c) => c[1].action === 'flow.activated')
    ).toBe(false);
  });

  it('ordem 2: a ativação gravou antes, o PUT que leu rascunho (sem validar) → 409, grafo válido continua ativo', async () => {
    const db = hookBeforeRpc(() =>
      setFlowStatus(apiCtx(), { id: 'flow-ok', status: 'active' })
    );
    const err = await expectServiceError(
      saveFlow(apiCtx({ db }), {
        id: 'flow-ok',
        body: BROKEN_PUT,
        validateWhenActive: true,
      }),
      'invalid_state',
      409
    );
    expect(err.details).toEqual({ status: 'active', reason: 'modified' });
    const t = getFlowTemplate('welcome_menu')!;
    expect(flowById('flow-ok')).toMatchObject({
      status: 'active',
      entry_node_id: t.entry_node_id,
    });
    expect(nodeKeys('flow-ok')).toEqual(t.nodes.map((n) => n.node_key));
  });

  it('sem corrida: a ativação grava condicionada ao status e ao updated_at lidos', async () => {
    const before = flowById('flow-ok').updated_at;
    await setFlowStatus(apiCtx(), { id: 'flow-ok', status: 'active' });
    const upd = writesTo('flows').find((w) => w.op === 'update')!;
    expect(upd.filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'account_id', value: ACCT },
        { op: 'eq', column: 'status', value: 'draft' },
        { op: 'eq', column: 'updated_at', value: before },
      ])
    );
    expect(flowById('flow-ok').status).toBe('active');
  });

  it('arquivado → ativo continua possível (condição é o status LIDO, não só draft)', async () => {
    flowById('flow-ok').status = 'archived';
    const out = await setFlowStatus(apiCtx(), {
      id: 'flow-ok',
      status: 'active',
    });
    if (out.dryRun) throw new Error('unexpected dry run');
    expect(out.value.status).toBe('active');
  });

  it('o fluxo sumiu entre a leitura e a ativação → 404, não 409', async () => {
    const db = hookBeforeUpdate('flows', async () => {
      seed.flows = seed.flows.filter((f) => f.id !== 'flow-ok');
    });
    await expectServiceError(
      setFlowStatus(apiCtx({ db }), { id: 'flow-ok', status: 'active' }),
      'not_found',
      404
    );
  });

  it('pausar e arquivar continuam incondicionais', async () => {
    flowById('flow-ok').status = 'active';
    await setFlowStatus(apiCtx(), { id: 'flow-ok', status: 'draft' });
    const upd = writesTo('flows').find((w) => w.op === 'update')!;
    expect(upd.filters.map((f) => f.column)).toEqual(['id', 'account_id']);
  });

  it('PUT num fluxo ATIVO validado (v1): dois PUTs concorrentes → o segundo recebe 409', async () => {
    flowById('flow-ok').status = 'active';
    const t = getFlowTemplate('welcome_menu')!;
    // A P-11 validou o fluxo ativo INTEIRO como estava lido; um PUT
    // concorrente que grave qualquer coisa no meio (aqui, só o nome) sobe
    // `updated_at` e derruba o segundo, que teria de validar de novo.
    const db = hookBeforeRpc(() =>
      saveFlow(apiCtx(), {
        id: 'flow-ok',
        body: { name: 'Renomeado' },
        validateWhenActive: true,
      })
    );
    await expectServiceError(
      saveFlow(apiCtx({ db }), {
        id: 'flow-ok',
        body: { nodes: t.nodes },
        validateWhenActive: true,
      }),
      'invalid_state',
      409
    );
    const call = fake.rpcCalls.at(-1)!;
    expect(call.args.p_expected_updated_at).toEqual(expect.any(String));
  });

  it('PUT da rota interna (sem P-11) não manda updated_at: só o status', async () => {
    await saveFlow(apiCtx(), { id: 'flow-ok', body: { name: 'Novo' } });
    expect(fake.rpcCalls[0].args).toMatchObject({
      p_expected_status: 'draft',
      p_expected_updated_at: null,
    });
  });
});

describe('Q-12 — cabeçalho e nós numa transação', () => {
  it('falha no meio da troca: 500, cabeçalho e nós intactos, nada gravado fora da RPC', async () => {
    // `failOn` derruba as escritas diretas nos nós: o código antigo gravava
    // o cabeçalho e só então falhava ao trocar os nós.
    useDb(
      { failOn: ['flow_nodes'] },
      {
        failWith: {
          flow_nodes_replace_for_account: {
            code: '23505',
            message: 'duplicate key value violates unique constraint',
          },
        },
      }
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expectServiceError(
      saveFlow(apiCtx(), {
        id: 'flow-1',
        body: {
          name: 'Nome novo',
          entry_node_id: 'start',
          nodes: [{ node_key: 'start', node_type: 'start', config: {} }],
        },
      }),
      'internal',
      500
    );
    errSpy.mockRestore();
    expect(flowById('flow-1')).toMatchObject({
      name: 'Boas-vindas',
      entry_node_id: null,
    });
    expect(nodeKeys('flow-1')).toEqual(['start']);
    expect(writesTo('flows')).toHaveLength(0);
    expect(writesTo('flow_nodes')).toHaveLength(0);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('manda o grafo inteiro numa chamada, sem flow_id, com posições padrão', async () => {
    await saveFlow(apiCtx(), {
      id: 'flow-1',
      body: {
        nodes: [
          { node_key: 'start', node_type: 'start', config: {} },
          {
            node_key: 'end',
            node_type: 'end',
            config: {},
            position_x: 10,
            position_y: 20,
          },
        ],
      },
    });
    expect(fake.rpcCalls).toHaveLength(1);
    expect(fake.rpcCalls[0].args.p_nodes).toEqual([
      {
        node_key: 'start',
        node_type: 'start',
        config: {},
        position_x: 0,
        position_y: 0,
      },
      {
        node_key: 'end',
        node_type: 'end',
        config: {},
        position_x: 10,
        position_y: 20,
      },
    ]);
  });

  it('só o cabeçalho: p_nodes null (não mexe no grafo)', async () => {
    await saveFlow(apiCtx(), { id: 'flow-1', body: { name: 'Outro' } });
    expect(fake.rpcCalls[0].args).toMatchObject({
      p_nodes: null,
      p_patch: { name: 'Outro' },
    });
    expect(nodeKeys('flow-1')).toEqual(['start']);
  });

  it('fluxo ativo volta para todos os canais: segue ativo, canal null, numa chamada só', async () => {
    flowById('flow-1').status = 'active';
    flowById('flow-1').channel_id = 'ch-1';
    await saveFlow(apiCtx(), { id: 'flow-1', body: { channel_id: null } });
    expect(fake.rpcCalls).toHaveLength(1);
    expect(writesTo('flows')).toHaveLength(0);
    expect(flowById('flow-1')).toMatchObject({
      status: 'active',
      channel_id: null,
    });
  });

  it('a 114 não aplicada (PGRST202): 503, nada gravado', async () => {
    useDb(
      {},
      {
        failWith: {
          flow_nodes_replace_for_account: {
            code: 'PGRST202',
            message: 'Could not find the function',
          },
        },
      }
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expectServiceError(
      saveFlow(apiCtx(), { id: 'flow-1', body: { name: 'X' } }),
      'internal',
      503
    );
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining('migration 114 not applied')
    );
    errSpy.mockRestore();
    expect(flowById('flow-1').name).toBe('Boas-vindas');
  });
});
