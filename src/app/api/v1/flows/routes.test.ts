import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { replaceRpcs } from '@/lib/service/test-replace-rpcs';
import { getFlowTemplate } from '@/lib/flows/templates';

// ---------------------------------------------------------------------------
// SPEC 090 F6 §8 — rotas `/api/v1/flows`. As guardas (escopo, orçamento de
// configuração, `flows_enabled` não estrito, `Idempotency-Key` só no POST)
// e o contrato do fio (envelope, serialização sem colunas de tenancy, dry
// run, P-11, recusa de `status`). O SERVIÇO é o real, sobre um banco em
// memória sem RLS (o `service_role` da chave): fluxo de outra conta tem de
// dar 404 também pela rota.
// ---------------------------------------------------------------------------

const ACCT = 'acct-1';
const OTHER = 'acct-2';
const ID = '11111111-1111-4111-8111-111111111111';
const ID_OTHER = '22222222-2222-4222-8222-222222222222';

const h = vi.hoisted(() => ({
  seed: {} as Record<string, Record<string, unknown>[]>,
}));

const requireApiKey = vi.fn();
vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: (...a: unknown[]) => requireApiKey(...a),
}));

const requirePlanFeature = vi.fn();
vi.mock('@/lib/api/v1/plan-feature', () => ({
  requirePlanFeature: (...a: unknown[]) => requirePlanFeature(...a),
}));

const requireConfigWriteBudget = vi.fn();
vi.mock('@/lib/api/v1/config-write-limit', () => ({
  requireConfigWriteBudget: (...a: unknown[]) => requireConfigWriteBudget(...a),
}));

const withIdempotency = vi.fn(
  (_k: unknown, _r: unknown, _b: unknown, handler: () => Promise<Response>) =>
    handler()
);
vi.mock('@/lib/api/v1/idempotency', () => ({
  withIdempotency: (...a: Parameters<typeof withIdempotency>) =>
    withIdempotency(...a),
}));

vi.mock('@/lib/api/v1/contacts', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/v1/contacts')>()),
  resolveAuditUserId: vi.fn(async () => 'owner-1'),
}));

vi.mock('@/lib/activity/record', () => ({
  recordActivity: vi.fn(async () => {}),
}));

import { recordActivity } from '@/lib/activity/record';
import { ApiError } from '@/lib/api/v1/respond';

import * as list from './route';
import * as one from './[id]/route';
import * as activate from './[id]/activate/route';
import * as deactivate from './[id]/deactivate/route';
import * as runs from './[id]/runs/route';
import * as templates from './templates/route';
import * as schema from './schema/route';

let fake: ReturnType<typeof fakeDb>;

function flowRow(over: Row = {}): Row {
  return {
    id: ID,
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
    created_at: '2026-12-01T10:00:00.000Z',
    updated_at: '2026-12-01T10:00:00.000Z',
    ...over,
  };
}

function seedValid(id: string, over: Row = {}) {
  const t = getFlowTemplate('welcome_menu')!;
  h.seed.flows.push(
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
    h.seed.flow_nodes.push({
      id: `${id}-${n.node_key}`,
      flow_id: id,
      node_key: n.node_key,
      node_type: n.node_type,
      config: n.config,
      position_x: 0,
      position_y: 0,
      created_at: '2026-12-01T10:00:00.000Z',
    });
  }
}

const params = (id = ID) => ({ params: Promise.resolve({ id }) });
const req = (path: string, method = 'GET', body?: unknown) =>
  new Request(`https://crm.test/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  h.seed = {
    channels: [
      {
        id: 'ch-1',
        account_id: ACCT,
        type: 'whatsapp_cloud',
        status: 'connected',
      },
    ],
    flows: [flowRow(), flowRow({ id: ID_OTHER, account_id: OTHER })],
    flow_nodes: [
      {
        id: 'n-1',
        flow_id: ID,
        node_key: 'start',
        node_type: 'start',
        config: {},
        position_x: 0,
        position_y: 0,
        created_at: '2026-12-01T10:00:00.000Z',
      },
    ],
    flow_runs: [],
  };
  fake = fakeDb(h.seed, { rpc: replaceRpcs(h.seed) });
  requireApiKey.mockResolvedValue({
    supabase: fake.db,
    accountId: ACCT,
    keyId: 'key-1',
    keyName: 'Integração',
    scopes: [],
  });
  requirePlanFeature.mockResolvedValue(undefined);
});

// ---------------------------------------------------------------------------
describe('guardas', () => {
  const cases: [string, () => Promise<Response>, string, boolean][] = [
    ['GET /flows', () => list.GET(req('/flows')), 'flows:read', false],
    [
      'POST /flows',
      () => list.POST(req('/flows', 'POST', { name: 'X' })),
      'flows:write',
      true,
    ],
    [
      'GET /flows/{id}',
      () => one.GET(req(`/flows/${ID}`), params()),
      'flows:read',
      false,
    ],
    [
      'PUT /flows/{id}',
      () => one.PUT(req(`/flows/${ID}`, 'PUT', { name: 'X' }), params()),
      'flows:write',
      true,
    ],
    [
      'DELETE /flows/{id}',
      () => one.DELETE(req(`/flows/${ID}`, 'DELETE'), params()),
      'flows:write',
      true,
    ],
    [
      'POST …/activate',
      () => activate.POST(req(`/flows/${ID}/activate`, 'POST'), params()),
      'flows:write',
      true,
    ],
    [
      'POST …/deactivate',
      () => deactivate.POST(req(`/flows/${ID}/deactivate`, 'POST'), params()),
      'flows:write',
      true,
    ],
    [
      'GET …/runs',
      () => runs.GET(req(`/flows/${ID}/runs`), params()),
      'flows:read',
      false,
    ],
    [
      'GET /flows/templates',
      () => templates.GET(req('/flows/templates')),
      'flows:read',
      false,
    ],
    [
      'GET /flows/schema',
      () => schema.GET(req('/flows/schema')),
      'flows:read',
      false,
    ],
  ];

  it.each(cases)(
    '%s: escopo, orçamento e flows_enabled',
    async (_n, run, scope, config) => {
      await run();
      expect(requireApiKey.mock.calls[0][1]).toBe(scope);
      expect(requireConfigWriteBudget).toHaveBeenCalledTimes(config ? 1 : 0);
      expect(requirePlanFeature).toHaveBeenCalledWith(
        expect.objectContaining({ accountId: ACCT }),
        'flows_enabled'
      );
    }
  );

  it('flows_enabled = false: 403 feature_not_in_plan e nada gravado', async () => {
    requirePlanFeature.mockRejectedValue(
      new ApiError('feature_not_in_plan', 'Flows is not included', 403)
    );
    const res = await list.POST(req('/flows', 'POST', { name: 'X' }));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('feature_not_in_plan');
    expect(fake.writes).toHaveLength(0);
  });

  it('Q-19: a recusa do plano não gasta o orçamento de configuração', async () => {
    requirePlanFeature.mockRejectedValue(
      new ApiError('feature_not_in_plan', 'Flows is not included', 403)
    );
    const res = await list.POST(req('/flows', 'POST', { name: 'X' }));
    expect(res.status).toBe(403);
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
  });

  it('Idempotency-Key só no POST de criação', async () => {
    await list.POST(req('/flows', 'POST', { name: 'X' }));
    await one.PUT(req(`/flows/${ID}`, 'PUT', { name: 'Y' }), params());
    await activate.POST(req(`/flows/${ID}/activate`, 'POST'), params());
    expect(withIdempotency).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
describe('GET /api/v1/flows', () => {
  it('lista só a conta, sem colunas de tenancy, com next_cursor', async () => {
    h.seed.flows.push(
      flowRow({
        id: '33333333-3333-4333-8333-333333333333',
        created_at: '2026-11-01T00:00:00.000Z',
      })
    );
    const res = await list.GET(req('/flows?limit=1'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).not.toHaveProperty('account_id');
    expect(body.data[0]).not.toHaveProperty('user_id');
    expect(typeof body.meta.next_cursor).toBe('string');
  });

  it('?status inválido: 400', async () => {
    const res = await list.GET(req('/flows?status=paused'));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('bad_request');
  });
});

// ---------------------------------------------------------------------------
describe('POST /api/v1/flows', () => {
  it('cria rascunho: 201, autor = dono da conta, flow.created com o ator api', async () => {
    const res = await list.POST(req('/flows', 'POST', { name: ' Novo ' }));
    expect(res.status).toBe(201);
    const { data } = await res.json();
    expect(data).toMatchObject({ name: 'Novo', status: 'draft' });
    expect(data).not.toHaveProperty('account_id');
    const row = h.seed.flows.find((f) => f.id === data.id)!;
    expect(row).toMatchObject({ account_id: ACCT, user_id: 'owner-1' });
    expect(vi.mocked(recordActivity).mock.calls[0][1]).toMatchObject({
      action: 'flow.created',
      resourceId: data.id,
      actor: { kind: 'api', keyId: 'key-1', keyName: 'Integração' },
    });
  });

  it.each(['status', 'is_active'])(
    '%s no corpo: 400 e nada gravado',
    async (field) => {
      const res = await list.POST(
        req('/flows', 'POST', { name: 'X', [field]: 'active' })
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error.message).toContain(field);
      expect(fake.writes).toHaveLength(0);
    }
  );

  it.each([[[{ node_key: 'a' }]], [5], ['"texto"']])(
    'corpo JSON que não é objeto (%j): 400 no POST e no PUT, nada gravado',
    async (body) => {
      seedValid(ID);
      const post = await list.POST(req('/flows', 'POST', body));
      expect(post.status).toBe(400);
      expect((await post.json()).error.message).toContain('JSON object');
      const put = await one.PUT(req(`/flows/${ID}`, 'PUT', body), params(ID));
      expect(put.status).toBe(400);
      expect(fake.writes).toHaveLength(0);
    }
  );

  it('corpo vazio: 400 name is required', async () => {
    const res = await list.POST(req('/flows', 'POST'));
    expect(res.status).toBe(400);
    expect((await res.json()).error.message).toBe('name is required');
  });

  it('JSON malformado: 400', async () => {
    const res = await list.POST(req('/flows', 'POST', '{nope'));
    expect(res.status).toBe(400);
  });

  it('modelo desconhecido: 400 unknown_template', async () => {
    const res = await list.POST(
      req('/flows', 'POST', { template_slug: 'nope' })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('unknown_template');
  });

  it.each(['constructor', '__proto__', 'toString'])(
    'template_slug "%s" (protótipo): 400 unknown_template (Q-21)',
    async (slug) => {
      const res = await list.POST(
        req('/flows', 'POST', { template_slug: slug })
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe('unknown_template');
    }
  );

  it('canal de outra conta: 400 channel_not_in_account', async () => {
    const res = await list.POST(
      req('/flows', 'POST', { name: 'X', channel_id: 'ch-x' })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('channel_not_in_account');
  });

  it('dry run: 200 com would_write sem tenancy, nada gravado nem registrado', async () => {
    const res = await list.POST(
      req('/flows?dry_run=true', 'POST', { template_slug: 'faq_bot' })
    );
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toMatchObject({ dry_run: true, valid: true });
    expect(data.would_write.flow).not.toHaveProperty('account_id');
    expect(data.would_write.flow).not.toHaveProperty('user_id');
    expect(data.would_write.nodes.length).toBeGreaterThan(0);
    expect(fake.writes).toHaveLength(0);
    expect(recordActivity).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
describe('GET / PUT / DELETE /api/v1/flows/{id}', () => {
  it('GET: fluxo com nós, sem flow_id nos nós', async () => {
    const res = await one.GET(req(`/flows/${ID}`), params());
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.id).toBe(ID);
    expect(data.nodes).toHaveLength(1);
    expect(data.nodes[0]).not.toHaveProperty('flow_id');
  });

  it.each([
    ['GET', () => one.GET(req(`/flows/${ID_OTHER}`), params(ID_OTHER))],
    [
      'PUT',
      () =>
        one.PUT(
          req(`/flows/${ID_OTHER}`, 'PUT', { name: 'X' }),
          params(ID_OTHER)
        ),
    ],
    [
      'DELETE',
      () => one.DELETE(req(`/flows/${ID_OTHER}`, 'DELETE'), params(ID_OTHER)),
    ],
    [
      'activate',
      () =>
        activate.POST(
          req(`/flows/${ID_OTHER}/activate`, 'POST'),
          params(ID_OTHER)
        ),
    ],
    [
      'deactivate',
      () =>
        deactivate.POST(
          req(`/flows/${ID_OTHER}/deactivate`, 'POST'),
          params(ID_OTHER)
        ),
    ],
    ['runs', () => runs.GET(req(`/flows/${ID_OTHER}/runs`), params(ID_OTHER))],
  ])(
    '%s de fluxo de outra conta: 404 not_found, nada gravado',
    async (_n, run) => {
      const res = await run();
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe('not_found');
      expect(fake.writes).toHaveLength(0);
    }
  );

  it('PUT em rascunho aceita grafo incompleto e registra flow.updated', async () => {
    const res = await one.PUT(
      req(`/flows/${ID}`, 'PUT', {
        nodes: [{ node_key: 'a', node_type: 'send_message', config: {} }],
      }),
      params()
    );
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.nodes.map((n: Row) => n.node_key)).toEqual(['a']);
    expect(vi.mocked(recordActivity).mock.calls[0][1]).toMatchObject({
      action: 'flow.updated',
      metadata: { nodes_replaced: true },
    });
  });

  it('P-11: PUT em fluxo ATIVO com grafo quebrado: 422 validation_failed, nada gravado', async () => {
    const ACTIVE = '44444444-4444-4444-8444-444444444444';
    seedValid(ACTIVE, { status: 'active' });
    const res = await one.PUT(
      req(`/flows/${ACTIVE}`, 'PUT', {
        nodes: [{ node_key: 'a', node_type: 'send_message', config: {} }],
      }),
      params(ACTIVE)
    );
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.code).toBe('validation_failed');
    expect(body.error.details.issues.length).toBeGreaterThan(0);
    expect(body.error.details.issues[0]).toHaveProperty('path');
    expect(fake.writes).toHaveLength(0);
  });

  it('P-11 em dry run: 200 valid:false com issues', async () => {
    const ACTIVE = '44444444-4444-4444-8444-444444444444';
    seedValid(ACTIVE, { status: 'active' });
    const res = await one.PUT(
      req(`/flows/${ACTIVE}?dry_run=true`, 'PUT', { entry_node_id: 'nope' }),
      params(ACTIVE)
    );
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data).toMatchObject({ dry_run: true, valid: false });
    expect(data.issues.map((i: Row) => i.path)).toContain('entry_node_id');
  });

  it('PUT com status: 400', async () => {
    const res = await one.PUT(
      req(`/flows/${ID}`, 'PUT', { status: 'active' }),
      params()
    );
    expect(res.status).toBe(400);
  });

  it('DELETE: 200 { id, deleted } e flow.deleted', async () => {
    const res = await one.DELETE(req(`/flows/${ID}`, 'DELETE'), params());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ id: ID, deleted: true });
    expect(h.seed.flows.map((f) => f.id)).toEqual([ID_OTHER]);
    expect(vi.mocked(recordActivity).mock.calls[0][1]).toMatchObject({
      action: 'flow.deleted',
      resourceLabel: 'Boas-vindas',
    });
  });

  it('DELETE com dry_run=true: 400 e nada apagado', async () => {
    const res = await one.DELETE(
      req(`/flows/${ID}?dry_run=true`, 'DELETE'),
      params()
    );
    expect(res.status).toBe(400);
    expect(h.seed.flows).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
describe('activate / deactivate', () => {
  it('ativar fluxo inválido: 422 com issues', async () => {
    const res = await activate.POST(
      req(`/flows/${ID}/activate`, 'POST'),
      params()
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe('validation_failed');
  });

  it('ativar fluxo válido: 200 active, flow.activated', async () => {
    const OK = '55555555-5555-4555-8555-555555555555';
    seedValid(OK);
    const res = await activate.POST(
      req(`/flows/${OK}/activate`, 'POST'),
      params(OK)
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({ id: OK, status: 'active' });
    expect(vi.mocked(recordActivity).mock.calls[0][1]).toMatchObject({
      action: 'flow.activated',
    });
  });

  it('dry run da ativação válida: 200 valid:true, nada muda', async () => {
    const OK = '55555555-5555-4555-8555-555555555555';
    seedValid(OK);
    const res = await activate.POST(
      req(`/flows/${OK}/activate?dry_run=true`, 'POST'),
      params(OK)
    );
    expect((await res.json()).data).toMatchObject({
      dry_run: true,
      valid: true,
    });
    expect(fake.writes).toHaveLength(0);
  });

  it('desativar volta para draft', async () => {
    h.seed.flows[0].status = 'active';
    const res = await deactivate.POST(
      req(`/flows/${ID}/deactivate`, 'POST'),
      params()
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe('draft');
  });
});

// ---------------------------------------------------------------------------
describe('runs, templates e schema', () => {
  it('runs: só do fluxo e da conta, sem vars nem contato embutido, paginado', async () => {
    h.seed.flow_runs = [
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        flow_id: ID,
        account_id: ACCT,
        status: 'completed',
        contact_id: 'c-1',
        started_at: '2026-12-02T10:00:00.000Z',
      },
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000002',
        flow_id: ID,
        account_id: ACCT,
        status: 'active',
        contact_id: 'c-2',
        started_at: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'aaaaaaaa-0000-4000-8000-000000000003',
        flow_id: ID,
        account_id: OTHER,
        status: 'active',
        started_at: '2026-12-03T10:00:00.000Z',
      },
    ];
    const res = await runs.GET(req(`/flows/${ID}/runs?limit=1`), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].contact_id).toBe('c-1');
    expect(typeof body.meta.next_cursor).toBe('string');
    const runsCall = fake.calls.find((c) => c.table === 'flow_runs')!;
    expect(runsCall.filters).toContainEqual({
      op: 'eq',
      column: 'account_id',
      value: ACCT,
    });
  });

  it('runs: as colunas pedidas não incluem vars nem o contato', async () => {
    const { API_FLOW_RUN_COLUMNS } = await import('@/lib/flows/service');
    expect(API_FLOW_RUN_COLUMNS).not.toMatch(/vars|contacts|phone|name/);
  });

  it('templates: lista rasa', async () => {
    const res = await templates.GET(req('/flows/templates'));
    const { data } = await res.json();
    expect(data[0]).toEqual(
      expect.objectContaining({
        slug: expect.any(String),
        node_count: expect.any(Number),
      })
    );
  });

  it('schema: documento com os tipos de nó', async () => {
    const res = await schema.GET(req('/flows/schema'));
    const { data } = await res.json();
    expect(data.node_types).toContain('send_buttons');
  });
});

// ---------------------------------------------------------------------------
describe('referências de outra conta nos nós (SPEC 090 F8)', () => {
  const TAG_MINE = '33333333-3333-4333-8333-333333333333';
  const TAG_OTHER = '44444444-4444-4444-8444-444444444444';
  const setTag = (tagId: string) => ({
    name: 'Com etiqueta',
    nodes: [
      { node_key: 'start', node_type: 'start', config: {} },
      {
        node_key: 'tag',
        node_type: 'set_tag',
        config: { mode: 'add', tag_id: tagId, next: null },
      },
    ],
  });

  beforeEach(() => {
    h.seed.tags = [
      { id: TAG_MINE, account_id: ACCT, name: 'minha' },
      { id: TAG_OTHER, account_id: OTHER, name: 'alheia' },
    ];
    h.seed.profiles = [];
    fake = fakeDb(h.seed, { rpc: replaceRpcs(h.seed) });
    requireApiKey.mockResolvedValue({
      supabase: fake.db,
      accountId: ACCT,
      keyId: 'key-1',
      keyName: 'Integração',
      scopes: [],
    });
  });

  it('PUT com set_tag de etiqueta de outra conta: 400 invalid_reference', async () => {
    const res = await one.PUT(
      req(`/flows/${ID}`, 'PUT', setTag(TAG_OTHER)),
      params()
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe('invalid_reference');
    expect(json.error.details.references).toEqual([
      { path: 'nodes[1].config.tag_id', kind: 'tag', id: TAG_OTHER },
    ]);
  });

  it('POST com set_tag de etiqueta de outra conta: 400 invalid_reference', async () => {
    const res = await list.POST(req('/flows', 'POST', setTag(TAG_OTHER)));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_reference');
  });

  it('handoff para quem não é membro atribuível da conta: 400', async () => {
    const res = await one.PUT(
      req(`/flows/${ID}`, 'PUT', {
        nodes: [
          { node_key: 'start', node_type: 'start', config: {} },
          {
            node_key: 'h',
            node_type: 'handoff',
            config: { assign_to: '55555555-5555-4555-8555-555555555555' },
          },
        ],
      }),
      params()
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.details.references[0]).toMatchObject({
      path: 'nodes[1].config.assign_to',
      kind: 'member',
    });
  });

  it('PUT com etiqueta da própria conta: passa', async () => {
    const res = await one.PUT(
      req(`/flows/${ID}`, 'PUT', setTag(TAG_MINE)),
      params()
    );
    expect(res.status).toBe(200);
  });

  // Q-23: a mídia de `send_media` é conferida ao gravar, não só no envio.
  const sendMedia = (mediaUrl: string) => ({
    name: 'Com mídia',
    nodes: [
      { node_key: 'start', node_type: 'start', config: {} },
      {
        node_key: 'm',
        node_type: 'send_media',
        config: {
          media_type: 'image',
          media_url: mediaUrl,
          next_node_key: null,
        },
      },
    ],
  });
  const storageUrl = (account: string) =>
    `https://p.supabase.co/storage/v1/object/sign/flow-media/account-${account}/x.png`;

  it('POST com send_media de arquivo de outra conta: 400 invalid_reference', async () => {
    const res = await list.POST(
      req('/flows', 'POST', sendMedia(storageUrl(OTHER)))
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe('invalid_reference');
    expect(json.error.details.references).toEqual([
      {
        path: 'nodes[1].config.media_url',
        kind: 'media',
        id: `account-${OTHER}/x.png`,
      },
    ]);
  });

  it('PUT com send_media de arquivo de outra conta: 400 invalid_reference', async () => {
    const res = await one.PUT(
      req(`/flows/${ID}`, 'PUT', sendMedia(storageUrl(OTHER))),
      params()
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_reference');
  });

  it('mídia e etiqueta de outra conta juntas: as duas no mesmo 400', async () => {
    const res = await one.PUT(
      req(`/flows/${ID}`, 'PUT', {
        nodes: [
          ...sendMedia(storageUrl(OTHER)).nodes,
          {
            node_key: 'tag',
            node_type: 'set_tag',
            config: { mode: 'add', tag_id: TAG_OTHER, next: null },
          },
        ],
      }),
      params()
    );
    expect(res.status).toBe(400);
    const refs = (await res.json()).error.details.references;
    expect(refs.map((r: { kind: string }) => r.kind)).toEqual(['media', 'tag']);
  });

  it('PUT com send_media da própria conta ou URL externa: passa', async () => {
    for (const url of [storageUrl(ACCT), 'https://example.com/menu.png']) {
      const res = await one.PUT(
        req(`/flows/${ID}`, 'PUT', sendMedia(url)),
        params()
      );
      expect(res.status).toBe(200);
    }
  });
});
