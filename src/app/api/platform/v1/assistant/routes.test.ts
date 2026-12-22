import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';

// /api/platform/v1/assistant (SPEC 091 F4b): cada rota pede o escopo certo à
// `requirePlatformApiKey` ANTES de qualquer outra coisa, devolve 404 sem tocar
// em nada quando a chave falha, chama a função de serviço que o console usa
// com `actor = 'api:<prefixo>'` e nunca aceita nem devolve a chave do provedor.

import { ApiError } from '@/lib/api/v1/respond';

const requirePlatformApiKey = vi.fn();
vi.mock('@/lib/platform/api-keys', () => ({
  requirePlatformApiKey: (...args: unknown[]) => requirePlatformApiKey(...args),
}));

const { lib, fwd, scheduleIndexing } = vi.hoisted(() => {
  const lib = {
    getAssistantAdminState: vi.fn(),
    updateAssistantConfig: vi.fn(),
    testAssistantProvider: vi.fn(),
    listPromptVersions: vi.fn(),
    updatePrompt: vi.fn(),
    restorePromptVersion: vi.fn(),
    listPlatformDocuments: vi.fn(),
    getPlatformDocument: vi.fn(),
    createPlatformDocument: vi.fn(),
    updatePlatformDocument: vi.fn(),
    deletePlatformDocument: vi.fn(),
    reindexPlatformDocument: vi.fn(),
    searchPlatformKnowledge: vi.fn(),
    getAssistantUsage: vi.fn(),
    listAssistantThreads: vi.fn(),
    getAssistantThread: vi.fn(),
    listAssistantTools: vi.fn(),
    updateAssistantTool: vi.fn(),
    listEscalations: vi.fn(),
    resolveEscalation: vi.fn(),
  };
  const fwd =
    (name: keyof typeof lib) =>
    (...args: unknown[]) =>
      lib[name](...args);
  return { lib, fwd, scheduleIndexing: vi.fn() };
});

vi.mock('@/lib/platform/assistant/admin/config-service', async (actual) => ({
  ...(await actual<
    typeof import('@/lib/platform/assistant/admin/config-service')
  >()),
  getAssistantAdminState: fwd('getAssistantAdminState'),
  updateAssistantConfig: fwd('updateAssistantConfig'),
  testAssistantProvider: fwd('testAssistantProvider'),
}));
vi.mock('@/lib/platform/assistant/admin/prompt-service', async (actual) => ({
  ...(await actual<
    typeof import('@/lib/platform/assistant/admin/prompt-service')
  >()),
  listPromptVersions: fwd('listPromptVersions'),
  updatePrompt: fwd('updatePrompt'),
  restorePromptVersion: fwd('restorePromptVersion'),
}));
vi.mock('@/lib/platform/assistant/admin/knowledge-service', async (actual) => ({
  ...(await actual<
    typeof import('@/lib/platform/assistant/admin/knowledge-service')
  >()),
  listPlatformDocuments: fwd('listPlatformDocuments'),
  getPlatformDocument: fwd('getPlatformDocument'),
  createPlatformDocument: fwd('createPlatformDocument'),
  updatePlatformDocument: fwd('updatePlatformDocument'),
  deletePlatformDocument: fwd('deletePlatformDocument'),
  reindexPlatformDocument: fwd('reindexPlatformDocument'),
  searchPlatformKnowledge: fwd('searchPlatformKnowledge'),
}));
vi.mock('@/lib/platform/assistant/admin/usage-service', async (actual) => ({
  ...(await actual<
    typeof import('@/lib/platform/assistant/admin/usage-service')
  >()),
  getAssistantUsage: fwd('getAssistantUsage'),
}));
vi.mock('@/lib/platform/assistant/admin/threads-service', async (actual) => ({
  ...(await actual<
    typeof import('@/lib/platform/assistant/admin/threads-service')
  >()),
  listAssistantThreads: fwd('listAssistantThreads'),
  getAssistantThread: fwd('getAssistantThread'),
}));
vi.mock('@/lib/platform/assistant/admin/tools-service', async (actual) => ({
  ...(await actual<
    typeof import('@/lib/platform/assistant/admin/tools-service')
  >()),
  listAssistantTools: fwd('listAssistantTools'),
  updateAssistantTool: fwd('updateAssistantTool'),
}));
vi.mock(
  '@/lib/platform/assistant/admin/escalations-service',
  async (actual) => ({
    ...(await actual<
      typeof import('@/lib/platform/assistant/admin/escalations-service')
    >()),
    listEscalations: fwd('listEscalations'),
    resolveEscalation: fwd('resolveEscalation'),
  })
);
// `route.ts` do console arrasta `requirePlatformOwner` (cookies) e `after()`.
vi.mock('@/lib/platform/assistant/admin/route', () => ({
  schedulePlatformIndexing: (...args: unknown[]) => scheduleIndexing(...args),
}));

import { GET as getAssistant, PATCH as patchAssistant } from './route';
import { GET as getVersions } from './prompt-versions/route';
import { POST as postRestore } from './prompt-versions/[id]/restore/route';
import {
  GET as getDocuments,
  POST as postDocument,
} from './knowledge/documents/route';
import {
  DELETE as deleteDocument,
  GET as getDocument,
  PATCH as patchDocument,
} from './knowledge/documents/[id]/route';
import { POST as postReindex } from './knowledge/documents/[id]/reindex/route';
import { POST as postSearch } from './knowledge/search/route';
import { GET as getUsage } from './usage/route';
import { GET as getThreads } from './threads/route';
import { GET as getThread } from './threads/[id]/route';
import { GET as getTools, PATCH as patchTools } from './tools/route';
import { POST as postTest } from './test/route';
import { GET as getEscalations } from './escalations/route';
import { PATCH as patchEscalation } from './escalations/[id]/route';

const ID = '44444444-4444-4444-8444-444444444444';
const SECRET = 'sk-or-v1-SEGREDO-DO-PROVEDOR-0123456789';
const DB = { marker: 'service-role' };
const ACTOR = 'api:zapcrm_platform_AbCd1234';
const KEY = {
  db: DB,
  keyId: 'k-assistant',
  keyPrefix: 'zapcrm_platform_AbCd1234',
  actor: ACTOR,
  scopes: [
    'platform:assistant:read',
    'platform:assistant:content',
    'platform:assistant:config',
  ],
  createdBy: 'owner-user',
  createdByEmail: 'bruno@zapcrmbr.com',
};

const none = { params: Promise.resolve({}) };
const withId = () => ({ params: Promise.resolve({ id: ID }) });
const json = (body: unknown, method = 'POST') =>
  new Request('http://localhost/api/platform/v1/assistant/x', {
    method,
    body: JSON.stringify(body),
  });
const get = (qs = '') =>
  new Request(`http://localhost/api/platform/v1/assistant/x${qs}`);

type Call = () => Promise<Response>;

const READ = 'platform:assistant:read';
// F4B-5: o escopo único `write` virou `content` (prompt, base, escalações) e
// `config` (modelo, orçamento, liga/desliga, ferramentas, teste). O
// `PATCH /assistant` mistura os dois: entra com qualquer um e confere por campo.
const CONTENT = 'platform:assistant:content';
const CONFIG = 'platform:assistant:config';
const EITHER = [CONTENT, CONFIG];

// Matriz escopo × endpoint (SPEC 091 §5.5). Escrita à mão de propósito.
const MATRIX: [string, string | string[], Call][] = [
  ['GET /assistant', READ, () => getAssistant(get(), none)],
  ['GET /assistant/prompt-versions', READ, () => getVersions(get(), none)],
  ['GET /assistant/knowledge/documents', READ, () => getDocuments(get(), none)],
  [
    'GET /assistant/knowledge/documents/{id}',
    READ,
    () => getDocument(get(), withId()),
  ],
  [
    'POST /assistant/knowledge/search',
    READ,
    () => postSearch(json({ query: 'plano' }), none),
  ],
  ['GET /assistant/usage', READ, () => getUsage(get(), none)],
  ['GET /assistant/threads', READ, () => getThreads(get(), none)],
  ['GET /assistant/threads/{id}', READ, () => getThread(get(), withId())],
  ['GET /assistant/tools', READ, () => getTools(get(), none)],
  ['GET /assistant/escalations', READ, () => getEscalations(get(), none)],
  [
    'PATCH /assistant/escalations/{id}',
    CONTENT,
    () => patchEscalation(json({ resolved: true }, 'PATCH'), withId()),
  ],
  [
    'PATCH /assistant',
    EITHER,
    () => patchAssistant(json({ is_active: false }, 'PATCH'), none),
  ],
  [
    'POST /assistant/prompt-versions/{id}/restore',
    CONTENT,
    () => postRestore(json({}), withId()),
  ],
  [
    'POST /assistant/knowledge/documents',
    CONTENT,
    () =>
      postDocument(
        json({ source_type: 'text', title: 'T', content: 'C' }),
        none
      ),
  ],
  [
    'PATCH /assistant/knowledge/documents/{id}',
    CONTENT,
    () => patchDocument(json({ title: 'x' }, 'PATCH'), withId()),
  ],
  [
    'DELETE /assistant/knowledge/documents/{id}',
    CONTENT,
    () => deleteDocument(json({}, 'DELETE'), withId()),
  ],
  [
    'POST /assistant/knowledge/documents/{id}/reindex',
    CONTENT,
    () => postReindex(json({}), withId()),
  ],
  [
    'PATCH /assistant/tools',
    CONFIG,
    () =>
      patchTools(
        json({ tool: 'get_plan_and_usage', enabled: true }, 'PATCH'),
        none
      ),
  ],
  ['POST /assistant/test', CONFIG, () => postTest(json({}), none)],
];

beforeEach(() => {
  requirePlatformApiKey.mockReset();
  scheduleIndexing.mockReset();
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
    expect(requirePlatformApiKey.mock.calls[0][1]).toEqual(scope);
    for (const fn of Object.values(lib)) expect(fn).not.toHaveBeenCalled();
    expect(scheduleIndexing).not.toHaveBeenCalled();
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

describe('escopos pedidos', () => {
  it('leituras pedem assistant:read; escritas, content ou config (nunca platform:read, accounts:write nem o antigo write)', async () => {
    requirePlatformApiKey.mockRejectedValue(
      new ApiError('not_found', 'Not found', 404)
    );
    for (const [name, scope, call] of MATRIX) {
      await call();
      const asked = requirePlatformApiKey.mock.calls.at(-1)![1];
      expect(asked, name).toEqual(scope);
      for (const a of [asked].flat()) {
        expect(a, name).toMatch(/^platform:assistant:(read|content|config)$/);
      }
    }
  });
});

// F4B-6: "se eu apago o `enforceAdminBucket` de uma rota, algum teste falha?"
// Antes, nenhum. Cada rota que escreve (ou gasta o provedor/embedding, ou lê
// até 50 000 linhas, F4B-8) tem de dar 429 na 31ª chamada do minuto.
describe('balde de 30/min por chave (enforceAdminBucket)', () => {
  const BUCKETED = MATRIX.filter(
    ([name, scope]) =>
      scope !== READ ||
      name === 'POST /assistant/knowledge/search' ||
      name === 'GET /assistant/usage'
  );

  it('a lista cobre todas as escritas e as duas leituras caras', () => {
    expect(BUCKETED.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        'PATCH /assistant',
        'POST /assistant/test',
        'PATCH /assistant/tools',
        'PATCH /assistant/escalations/{id}',
        'POST /assistant/prompt-versions/{id}/restore',
        'POST /assistant/knowledge/documents',
        'PATCH /assistant/knowledge/documents/{id}',
        'DELETE /assistant/knowledge/documents/{id}',
        'POST /assistant/knowledge/documents/{id}/reindex',
        'POST /assistant/knowledge/search',
        'GET /assistant/usage',
      ])
    );
    expect(BUCKETED).toHaveLength(11);
  });

  it.each(BUCKETED)(
    '%s: a 31ª chamada no minuto é 429',
    async (name, _s, call) => {
      // Chave própria por rota: o balde é por chave e vive no processo.
      requirePlatformApiKey.mockResolvedValue({ ...KEY, keyId: `rl-${name}` });
      for (const fn of Object.values(lib)) {
        fn.mockResolvedValue({ ok: true, data: {} });
      }
      for (let i = 0; i < 30; i++) {
        const res = await call();
        expect(res.status, `${name} #${i + 1}`).not.toBe(429);
      }
      for (const fn of Object.values(lib)) fn.mockClear();
      scheduleIndexing.mockClear();

      const res = await call();
      expect(res.status).toBe(429);
      expect((await res.json()).error.code).toBe('rate_limited');
      expect(res.headers.get('retry-after')).toBeTruthy();
      for (const fn of Object.values(lib)) expect(fn).not.toHaveBeenCalled();
      expect(scheduleIndexing).not.toHaveBeenCalled();
    }
  );

  it('leituras comuns não gastam o balde (só as caras e as escritas)', async () => {
    requirePlatformApiKey.mockResolvedValue({ ...KEY, keyId: 'rl-leitura' });
    lib.listAssistantThreads.mockResolvedValue({ ok: true, data: {} });
    for (let i = 0; i < 40; i++) {
      expect((await getThreads(get(), none)).status).not.toBe(429);
    }
  });
});

// F4B-4: a recusa de chave/provedor deixa rastro no log (ator + código, sem
// corpo), para responder "alguém tentou mandar uma chave pela API?".
describe('recusas key_not_accepted / console_only vão ao log (F4B-4)', () => {
  let warn: MockInstance<typeof console.warn>;
  beforeEach(() => {
    requirePlatformApiKey.mockResolvedValue({ ...KEY, keyId: 'refusal' });
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  const logged = () =>
    warn.mock.calls.map((c: unknown[]) => JSON.stringify(c)).join('\n');

  it('PATCH /assistant com api_key → warn com ator e código, sem o valor', async () => {
    const res = await patchAssistant(
      json({ model: 'm', api_key: SECRET }, 'PATCH'),
      none
    );
    expect(res.status).toBe(400);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(logged()).toContain(ACTOR);
    expect(logged()).toContain('key_not_accepted');
    expect(logged()).not.toContain(SECRET);
  });

  it('PATCH /assistant com provider → warn console_only', async () => {
    await patchAssistant(json({ provider: 'openai' }, 'PATCH'), none);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(logged()).toContain(ACTOR);
    expect(logged()).toContain('console_only');
  });

  it('POST /assistant/test com api_key → warn key_not_accepted', async () => {
    await postTest(json({ api_key: SECRET }), none);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(logged()).toContain('key_not_accepted');
    expect(logged()).not.toContain(SECRET);
  });

  it('PATCH /assistant/tools com credencial no config → 400 e warn (F4B-10)', async () => {
    const res = await patchTools(
      json(
        { tool: 'get_plan_and_usage', config: { api_key: SECRET } },
        'PATCH'
      ),
      none
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('key_not_accepted');
    expect(lib.updateAssistantTool).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(logged()).not.toContain(SECRET);
  });

  it('outros 400 (campo desconhecido, valor inválido) não poluem o log', async () => {
    await patchAssistant(json({ model: '' }, 'PATCH'), none);
    await patchAssistant(json({ nao_existe: 1 }, 'PATCH'), none);
    expect(warn).not.toHaveBeenCalled();
  });
});

// F4B-1 no nível da rota: o corpo cru do HTTP (não `JSON.stringify` de um
// objeto que já nasceu com protótipo) com `__proto__` próprio.
describe('PATCH /assistant com __proto__ no JSON cru (F4B-1)', () => {
  beforeEach(() => {
    requirePlatformApiKey.mockResolvedValue({ ...KEY, keyId: 'proto' });
  });

  it.each([
    `{"is_active":true,"__proto__":{"api_key":"${SECRET}"}}`,
    `{"model":"m","__proto__":{"provider":"anthropic","embeddings_api_key":"${SECRET}"}}`,
    `{"__proto__":{"embeddings_api_key":null},"model":"m"}`,
  ])('%s → 400 e nada gravado', async (raw) => {
    const res = await patchAssistant(
      new Request('http://localhost/api/platform/v1/assistant', {
        method: 'PATCH',
        body: raw,
      }),
      none
    );
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain(SECRET);
    expect(lib.updateAssistantConfig).not.toHaveBeenCalled();
    expect(lib.updatePrompt).not.toHaveBeenCalled();
  });
});

describe('corpo grande demais (F4B-8)', () => {
  it('Content-Length acima do teto → 413 payload_too_large, nada roda', async () => {
    requirePlatformApiKey.mockResolvedValue({ ...KEY, keyId: 'big' });
    const res = await postDocument(
      new Request(
        'http://localhost/api/platform/v1/assistant/knowledge/documents',
        {
          method: 'POST',
          body: '{}',
          headers: { 'content-length': String(50 * 1024 * 1024) },
        }
      ),
      none
    );
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe('payload_too_large');
    expect(lib.createPlatformDocument).not.toHaveBeenCalled();
  });
});

describe('com chave válida', () => {
  beforeEach(() => {
    requirePlatformApiKey.mockResolvedValue(KEY);
  });

  const ctxOf = (fn: { mock: { calls: unknown[][] } }) =>
    fn.mock.calls[0][0] as { db: unknown; actor: string; userId: unknown };

  it('GET /assistant: estado mascarado, ator da chave, sem usuário', async () => {
    lib.getAssistantAdminState.mockResolvedValue({
      configured: true,
      active: true,
      hasKey: true,
      hasEmbeddingsKey: false,
      provider: 'openrouter',
      model: 'm',
      embeddingsProvider: 'openai',
      systemPrompt: 'p',
      dailyTokenBudget: 10,
      providerOptions: {},
      updatedAt: null,
      defaults: { provider: 'openrouter', model: 'm', dailyTokenBudget: 10 },
      apiKey: SECRET,
    });
    const res = await getAssistant(get(), none);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(SECRET);
    expect(JSON.parse(text).data.state).toMatchObject({
      hasKey: true,
      systemPrompt: 'p',
    });
    expect(ctxOf(lib.getAssistantAdminState)).toEqual({
      db: DB,
      actor: ACTOR,
      userId: null,
      keyId: 'k-assistant',
      urlHostAllowlist: expect.any(Array),
      urlHostAllowlistDiscarded: expect.any(Array),
    });
  });

  it.each(['api_key', 'embeddings_api_key', 'apiKey', 'secret'])(
    'PATCH /assistant com %s → 400, nada gravado, segredo não ecoa',
    async (field) => {
      const res = await patchAssistant(
        json({ model: 'm', [field]: SECRET }, 'PATCH'),
        none
      );
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(JSON.parse(text).error.code).toBe('key_not_accepted');
      expect(text).not.toContain(SECRET);
      expect(lib.updateAssistantConfig).not.toHaveBeenCalled();
      expect(lib.updatePrompt).not.toHaveBeenCalled();
    }
  );

  it('PATCH /assistant: config e prompt vão às funções do console com o ator da chave', async () => {
    lib.updateAssistantConfig.mockResolvedValue({
      ok: true,
      data: { state: {}, reindexRecommended: false },
    });
    lib.updatePrompt.mockResolvedValue({
      ok: true,
      data: { changed: true, version_id: ID },
    });
    lib.getAssistantAdminState.mockResolvedValue({ apiKey: SECRET });
    const res = await patchAssistant(
      json(
        {
          model: 'anthropic/claude-haiku-5.5',
          is_active: true,
          system_prompt: 'Novo prompt',
          prompt_note: 'ajuste',
        },
        'PATCH'
      ),
      none
    );
    expect(res.status).toBe(200);
    expect(ctxOf(lib.updateAssistantConfig).actor).toBe(ACTOR);
    expect(lib.updateAssistantConfig.mock.calls[0][1]).toEqual({
      model: 'anthropic/claude-haiku-5.5',
      is_active: true,
    });
    expect(ctxOf(lib.updatePrompt).actor).toBe(ACTOR);
    expect(lib.updatePrompt.mock.calls[0][1]).toEqual({
      system_prompt: 'Novo prompt',
      note: 'ajuste',
    });
    const text = await res.text();
    expect(text).not.toContain(SECRET);
    expect(JSON.parse(text).data.prompt).toEqual({
      changed: true,
      version_id: ID,
    });
  });

  it('PATCH /assistant: falha da configuração não grava o prompt e vira o envelope', async () => {
    lib.updateAssistantConfig.mockResolvedValue({
      ok: false,
      status: 409,
      code: 'not_configured',
      error: 'Set the provider first',
    });
    const res = await patchAssistant(
      json({ is_active: true, system_prompt: 'x' }, 'PATCH'),
      none
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('not_configured');
    expect(lib.updatePrompt).not.toHaveBeenCalled();
  });

  it('POST /assistant/test: só model; chave ou provedor → 400 sem chamar o provedor', async () => {
    for (const body of [{ api_key: SECRET }, { provider: 'openai' }]) {
      const res = await postTest(json(body), none);
      expect(res.status).toBe(400);
      expect(await res.text()).not.toContain(SECRET);
    }
    expect(lib.testAssistantProvider).not.toHaveBeenCalled();

    lib.testAssistantProvider.mockResolvedValue({
      ok: true,
      data: { ok: true, provider: 'openrouter', model: 'm2' },
    });
    const res = await postTest(json({ model: 'm2' }), none);
    expect(res.status).toBe(200);
    expect(ctxOf(lib.testAssistantProvider).actor).toBe(ACTOR);
    expect(lib.testAssistantProvider.mock.calls[0][1]).toEqual({ model: 'm2' });
  });

  it('POST /assistant/knowledge/search: seletor de plano chega ao serviço', async () => {
    lib.searchPlatformKnowledge.mockResolvedValue({
      ok: true,
      data: { hits: [], plan_code: 'pro' },
    });
    const res = await postSearch(
      json({ query: 'como emitir nota?', plan_code: 'pro' }),
      none
    );
    expect(res.status).toBe(200);
    expect(lib.searchPlatformKnowledge.mock.calls[0][1]).toMatchObject({
      query: 'como emitir nota?',
      plan_code: 'pro',
    });
    expect((await res.json()).data.plan_code).toBe('pro');
  });

  it('POST /assistant/knowledge/search: plano inválido ou campo desconhecido → 400', async () => {
    for (const body of [
      { query: 'x', plan_code: '  ' },
      { query: 'x', audience: ['all'] },
      { query: '' },
    ]) {
      const res = await postSearch(json(body), none);
      expect(res.status).toBe(400);
    }
    expect(lib.searchPlatformKnowledge).not.toHaveBeenCalled();
  });

  it('POST /assistant/knowledge/documents: 201, audience validada pelo serviço e indexação agendada', async () => {
    lib.createPlatformDocument.mockResolvedValue({
      ok: true,
      data: { id: ID, status: 'pending' },
    });
    const res = await postDocument(
      json({
        source_type: 'text',
        title: 'Planos',
        content: 'Texto',
        audience: ['pro'],
      }),
      none
    );
    expect(res.status).toBe(201);
    expect((await res.json()).data).toEqual({ id: ID, status: 'pending' });
    expect(ctxOf(lib.createPlatformDocument).actor).toBe(ACTOR);
    expect(lib.createPlatformDocument.mock.calls[0][1]).toMatchObject({
      source_type: 'text',
      audience: ['pro'],
    });
    expect(scheduleIndexing).toHaveBeenCalledWith([ID]);
  });

  it('POST /assistant/knowledge/documents: arquivo não entra por JSON; corpo inválido → 400', async () => {
    for (const body of [{ source_type: 'file' }, { foo: 1 }, null]) {
      const res = await postDocument(json(body), none);
      expect(res.status).toBe(400);
    }
    expect(lib.createPlatformDocument).not.toHaveBeenCalled();
    expect(scheduleIndexing).not.toHaveBeenCalled();
  });

  it('PATCH de documento: reindexa só quando o serviço pede', async () => {
    lib.updatePlatformDocument.mockResolvedValue({
      ok: true,
      data: { document: { id: ID }, reindex: true },
    });
    await patchDocument(json({ content: 'novo' }, 'PATCH'), withId());
    expect(lib.updatePlatformDocument.mock.calls[0][1]).toEqual({
      id: ID,
      patch: { content: 'novo' },
    });
    expect(scheduleIndexing).toHaveBeenCalledWith([ID]);

    scheduleIndexing.mockReset();
    lib.updatePlatformDocument.mockResolvedValue({
      ok: true,
      data: { document: { id: ID }, reindex: false },
    });
    await patchDocument(json({ is_enabled: false }, 'PATCH'), withId());
    expect(scheduleIndexing).not.toHaveBeenCalled();
  });

  it('DELETE de documento: chama deletePlatformDocument com o ator e devolve o resultado', async () => {
    lib.deletePlatformDocument.mockResolvedValue({
      ok: true,
      data: { id: ID, deleted: true },
    });
    const res = await deleteDocument(json({}, 'DELETE'), withId());
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ id: ID, deleted: true });
    expect(ctxOf(lib.deletePlatformDocument).actor).toBe(ACTOR);
    expect(lib.deletePlatformDocument.mock.calls[0][1]).toEqual({ id: ID });
  });

  it('id que não é UUID → 404 sem consultar o serviço', async () => {
    const bad = { params: Promise.resolve({ id: 'abc' }) };
    const calls = [
      deleteDocument(json({}, 'DELETE'), bad),
      getDocument(get(), bad),
      patchDocument(json({ title: 'x' }, 'PATCH'), bad),
      postReindex(json({}), bad),
      postRestore(json({}), bad),
      getThread(get(), bad),
    ];
    for (const res of await Promise.all(calls)) expect(res.status).toBe(404);
    for (const fn of Object.values(lib)) expect(fn).not.toHaveBeenCalled();
  });

  it('reindex e restore passam o ator; reindex agenda a indexação', async () => {
    lib.reindexPlatformDocument.mockResolvedValue({
      ok: true,
      data: { id: ID, status: 'pending' },
    });
    lib.restorePromptVersion.mockResolvedValue({
      ok: true,
      data: { changed: true, version_id: ID },
    });
    await postReindex(json({}), withId());
    await postRestore(json({}), withId());
    expect(ctxOf(lib.reindexPlatformDocument).actor).toBe(ACTOR);
    expect(ctxOf(lib.restorePromptVersion).actor).toBe(ACTOR);
    expect(scheduleIndexing).toHaveBeenCalledWith([ID]);
  });

  it('conversas saem sem o nome de quem perguntou', async () => {
    const thread = {
      id: ID,
      account_id: 'a',
      account_name: 'Loja',
      user_id: 'u',
      user_name: 'Maria da Silva',
      status: 'escalated',
      escalated_at: null,
      last_message_at: null,
      created_at: 'x',
    };
    lib.listAssistantThreads.mockResolvedValue({
      ok: true,
      data: { threads: [thread], hasMore: false },
    });
    lib.getAssistantThread.mockResolvedValue({
      ok: true,
      data: { thread, messages: [{ id: 'm', role: 'user', content: 'oi' }] },
    });
    const list = await (await getThreads(get('?escalated=true'), none)).text();
    const one = await (await getThread(get(), withId())).text();
    expect(list).not.toContain('Maria');
    expect(one).not.toContain('Maria');
    expect(JSON.parse(list).data.threads[0]).toMatchObject({
      account_name: 'Loja',
      user_id: 'u',
    });
    expect(JSON.parse(one).data.messages).toHaveLength(1);
    expect(lib.listAssistantThreads.mock.calls[0][1]).toMatchObject({
      escalated: true,
    });
  });

  it('consulta inválida (days, limit) → 400 do serviço, em envelope', async () => {
    const usage = await getUsage(get('?days=999'), none);
    expect(usage.status).toBe(400);
    expect((await usage.json()).error.code).toBe('bad_request');
    const threads = await getThreads(get('?status=zzz'), none);
    expect(threads.status).toBe(400);
    expect(lib.getAssistantUsage).not.toHaveBeenCalled();
    expect(lib.listAssistantThreads).not.toHaveBeenCalled();
  });

  it('S-1: GET /escalations passa o filtro; PATCH resolve com o ator da chave', async () => {
    lib.listEscalations.mockResolvedValue({
      ok: true,
      data: { escalations: [], hasMore: false },
    });
    lib.resolveEscalation.mockResolvedValue({
      ok: true,
      data: { escalation: { id: ID, state: 'resolved' }, changed: true },
    });
    const list = await getEscalations(get('?state=all&limit=10'), none);
    expect(list.status).toBe(200);
    expect(lib.listEscalations.mock.calls[0][1]).toEqual({
      state: 'all',
      limit: 10,
      offset: 0,
    });
    const res = await patchEscalation(
      json({ resolved: true }, 'PATCH'),
      withId()
    );
    expect(res.status).toBe(200);
    expect(ctxOf(lib.resolveEscalation).actor).toBe(ACTOR);
    expect(lib.resolveEscalation.mock.calls[0][1]).toEqual({ id: ID });
  });

  it('S-1: PATCH /escalations com corpo inválido ou id não-UUID não chama o serviço', async () => {
    expect(
      (await patchEscalation(json({ resolved: false }, 'PATCH'), withId()))
        .status
    ).toBe(400);
    expect(
      (
        await patchEscalation(json({ resolved: true }, 'PATCH'), {
          params: Promise.resolve({ id: 'nope' }),
        })
      ).status
    ).toBe(404);
    expect((await getEscalations(get('?state=closed'), none)).status).toBe(400);
    expect(lib.resolveEscalation).not.toHaveBeenCalled();
    expect(lib.listEscalations).not.toHaveBeenCalled();
  });

  it('PATCH /assistant/tools passa o ator', async () => {
    lib.updateAssistantTool.mockResolvedValue({
      ok: true,
      data: { tool: { tool: 'x', enabled: true } },
    });
    const res = await patchTools(
      json({ tool: 'get_plan_and_usage', enabled: true }, 'PATCH'),
      none
    );
    expect(res.status).toBe(200);
    expect(ctxOf(lib.updateAssistantTool).actor).toBe(ACTOR);
    expect(lib.updateAssistantTool.mock.calls[0][1]).toEqual({
      tool: 'get_plan_and_usage',
      enabled: true,
    });

    const unknown = await patchTools(
      json({ tool: 'drop_table' }, 'PATCH'),
      none
    );
    expect(unknown.status).toBe(400);
  });

  it('erro do serviço vira o envelope { error: { code, message } }', async () => {
    lib.listPlatformDocuments.mockResolvedValue({
      ok: false,
      status: 500,
      code: 'internal_error',
      error: 'Failed to load the documents',
    });
    const res = await getDocuments(get(), none);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: {
        code: 'internal_error',
        message: 'Failed to load the documents',
      },
    });
  });
});
