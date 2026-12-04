import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 F3 §8: as rotas v1 do agente e da base de conhecimento de ponta
// a ponta contra um banco em memória com DUAS contas, com o serviço, o
// contexto e os adaptadores reais. Mockados: a chave (devolve o cliente
// service_role), os orçamentos, o plano e a idempotência (espiados, para
// ver quem os chama), o provedor de IA, a indexação em `after()` e a
// atividade.

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const CFG_A = 'aaaaaaaa-9999-4000-8000-000000000001';
const DOC_A = 'aaaaaaaa-6666-4000-8000-000000000001';
const DOC_B = 'bbbbbbbb-6666-4000-8000-000000000002';
const VER_B = 'bbbbbbbb-8888-4000-8000-000000000002';
const EX_B = 'bbbbbbbb-3333-4000-8000-000000000002';

const h = vi.hoisted(() => ({
  db: null as unknown,
  scopeError: null as unknown,
  planError: null as unknown,
  draftLimited: false,
}));

const requireApiKey = vi.fn(async (_req: Request, scope: string) => {
  if (h.scopeError) throw h.scopeError;
  return {
    supabase: h.db,
    accountId: 'aaaaaaaa-0000-4000-8000-000000000001',
    keyId: 'key-1',
    keyName: 'Zapier',
    scopes: [scope],
  };
});
vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: (...a: [Request, string]) => requireApiKey(...a),
}));

const requireConfigWriteBudget = vi.fn();
vi.mock('@/lib/api/v1/config-write-limit', () => ({
  requireConfigWriteBudget: (...a: unknown[]) => requireConfigWriteBudget(...a),
}));

const requirePlanFeature = vi.fn<(...a: unknown[]) => Promise<void>>(
  async () => {
    if (h.planError) throw h.planError;
  }
);
vi.mock('@/lib/api/v1/plan-feature', () => ({
  requirePlanFeature: (...a: unknown[]) => requirePlanFeature(...a),
}));

type RateResult = {
  success: boolean;
  limit: number;
  remaining: number;
  reset: number;
};
const checkRateLimit = vi.fn<(...a: unknown[]) => RateResult>(() =>
  h.draftLimited
    ? { success: false, limit: 60, remaining: 0, reset: Date.now() + 1000 }
    : { success: true, limit: 60, remaining: 59, reset: Date.now() + 1000 }
);
vi.mock('@/lib/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  checkRateLimit: (...a: unknown[]) => checkRateLimit(...a),
}));

const withIdempotency = vi.fn(
  (_k: unknown, _r: unknown, _b: unknown, handler: () => Promise<Response>) =>
    handler()
);
vi.mock('@/lib/api/v1/idempotency', () => ({
  withIdempotency: (...a: Parameters<typeof withIdempotency>) =>
    withIdempotency(...a),
}));

const scheduleIndexing = vi.fn();
vi.mock('@/lib/ai/ingest/route-helpers', () => ({
  scheduleIndexing: (...a: unknown[]) => scheduleIndexing(...a),
}));

const recordActivity = vi.fn<(...a: unknown[]) => Promise<void>>(
  async () => {}
);
vi.mock('@/lib/activity/record', () => ({
  recordActivity: (...a: unknown[]) => recordActivity(...a),
}));

const loadAiConfig = vi.fn();
const loadEmbeddingsTarget = vi.fn(async () => ({
  target: null,
  corrupt: false,
}));
vi.mock('@/lib/ai/config', () => ({
  loadAiConfig: (...a: unknown[]) => loadAiConfig(...a),
  loadEmbeddingsTarget: () => loadEmbeddingsTarget(),
}));
const composeAgentTurn = vi.fn();
vi.mock('@/lib/ai/compose', () => ({
  composeAgentTurn: (...a: unknown[]) => composeAgentTurn(...a),
}));
const generateReply = vi.fn();
vi.mock('@/lib/ai/generate', () => ({
  generateReply: (...a: unknown[]) => generateReply(...a),
}));
const validateAiCredentials = vi.fn();
vi.mock('@/lib/ai/validate', () => ({
  validateAiCredentials: (...a: unknown[]) => validateAiCredentials(...a),
}));
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (s: string) => s.replace(/^enc:/, ''),
}));

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { ApiError } from '@/lib/api/v1/respond';

import * as agent from './route';
import * as versions from './prompt-versions/route';
import * as restore from './prompt-versions/[id]/restore/route';
import * as test from './test/route';
import * as tools from './tools/route';
import * as examples from './examples/route';
import * as example from './examples/[id]/route';
import * as documents from '../knowledge/documents/route';
import * as document from '../knowledge/documents/[id]/route';
import * as reindex from '../knowledge/documents/[id]/reindex/route';
import * as search from '../knowledge/search/route';

function seed(): Record<string, Row[]> {
  return {
    accounts: [
      { id: A, owner_user_id: 'owner-a' },
      { id: B, owner_user_id: 'owner-b' },
    ],
    ai_configs: [
      {
        id: CFG_A,
        account_id: A,
        provider: 'openai',
        model: 'gpt-4o-mini',
        system_prompt: 'Be nice.',
        is_active: true,
        auto_reply_enabled: false,
        auto_reply_max_per_conversation: 3,
        handoff_agent_id: null,
        embeddings_provider: 'openai',
        provider_options: {},
        updated_at: '2026-12-01T00:00:00Z',
        api_key: 'enc:sk-SECRET',
        embeddings_api_key: null,
        tools_config: {},
      },
    ],
    ai_prompt_versions: [
      {
        id: VER_B,
        account_id: B,
        system_prompt: 'B',
        source: 'panel',
        created_at: '2026-11-01T00:00:00Z',
      },
    ],
    ai_knowledge_documents: [
      {
        id: DOC_A,
        account_id: A,
        created_by: 'owner-a',
        title: 'Hours',
        content: 'Open 9-18',
        content_hash: 'h1',
        source_type: 'text',
        status: 'ready',
        is_enabled: true,
        tags: [],
        index_started_at: null,
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
      {
        id: DOC_B,
        account_id: B,
        title: 'Of B',
        content: 'b',
        source_type: 'text',
        status: 'ready',
        is_enabled: true,
        tags: [],
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
    ],
    ai_examples: [
      {
        id: EX_B,
        account_id: B,
        customer_message: 'b',
        ideal_response: 'b',
        status: 'candidate',
        source: 'manual',
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
    ],
    ai_custom_tools: [],
    profiles: [],
    tags: [],
    pipelines: [],
    pipeline_stages: [],
    custom_fields: [],
  };
}

let fake: ReturnType<typeof fakeDb>;

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (path: string, method = 'GET', body?: unknown) =>
  new Request(`https://crm.test/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const json = async (res: Response) => (await res.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  fake = fakeDb(seed());
  h.db = fake.db;
  h.scopeError = null;
  h.planError = null;
  h.draftLimited = false;
});

describe('guards', () => {
  it('reads ask agent:read, check ai_enabled and skip the config budget', async () => {
    await agent.GET(req('/agent'));
    await versions.GET(req('/agent/prompt-versions'));
    await tools.GET(req('/agent/tools'));
    await examples.GET(req('/agent/examples'));
    await documents.GET(req('/knowledge/documents'));
    await document.GET(req(`/knowledge/documents/${DOC_A}`), params(DOC_A));
    expect(new Set(requireApiKey.mock.calls.map((c) => c[1]))).toEqual(
      new Set(['agent:read'])
    );
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
    expect(requirePlanFeature).toHaveBeenCalledTimes(6);
    expect(
      requirePlanFeature.mock.calls.every((c) => c[1] === 'ai_enabled')
    ).toBe(true);
  });

  it('knowledge/search is a read that pays the config budget (P-15)', async () => {
    await search.POST(req('/knowledge/search', 'POST', { query: '' }));
    expect(requireApiKey.mock.calls[0][1]).toBe('agent:read');
    expect(requireConfigWriteBudget).toHaveBeenCalledTimes(1);
  });

  it('every write asks agent:write and pays the config budget', async () => {
    await agent.PATCH(req('/agent', 'PATCH', { auto_reply_enabled: true }));
    await tools.PATCH(
      req('/agent/tools', 'PATCH', {
        tools: { search_knowledge: { enabled: true } },
      })
    );
    await examples.POST(
      req('/agent/examples', 'POST', {
        customer_message: 'a',
        ideal_response: 'b',
      })
    );
    await document.DELETE(
      req(`/knowledge/documents/${DOC_A}`, 'DELETE'),
      params(DOC_A)
    );
    expect(new Set(requireApiKey.mock.calls.map((c) => c[1]))).toEqual(
      new Set(['agent:write'])
    );
    expect(requireConfigWriteBudget).toHaveBeenCalledTimes(4);
  });

  it('plan without ai_enabled → 403 feature_not_in_plan, nothing written', async () => {
    h.planError = new ApiError(
      'feature_not_in_plan',
      'AI agent is not included',
      403
    );
    const res = await agent.PATCH(
      req('/agent', 'PATCH', { auto_reply_enabled: true })
    );
    expect(res.status).toBe(403);
    expect((await json(res)).error.code).toBe('feature_not_in_plan');
    expect(fake.writes).toEqual([]);
  });

  it('Q-19: a refusal by the plan spends neither the config budget nor the draft wallet', async () => {
    h.planError = new ApiError(
      'feature_not_in_plan',
      'AI agent is not included',
      403
    );
    const res = await examples.POST(
      req('/agent/examples', 'POST', {
        customer_message: 'a',
        ideal_response: 'b',
      })
    );
    expect(res.status).toBe(403);
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
    expect(checkRateLimit).not.toHaveBeenCalled();
  });

  it('?dry_run=true on an agent write → 400 (P-14), nothing written', async () => {
    const res = await agent.PATCH(
      req('/agent?dry_run=true', 'PATCH', { auto_reply_enabled: true })
    );
    expect(res.status).toBe(400);
    expect(fake.writes).toEqual([]);
  });

  it('Idempotency-Key wraps only the two creates', async () => {
    await examples.POST(
      req('/agent/examples', 'POST', {
        customer_message: 'a',
        ideal_response: 'b',
      })
    );
    await documents.POST(
      req('/knowledge/documents', 'POST', {
        source_type: 'text',
        title: 'T',
        content: 'brand new text',
      })
    );
    await agent.PATCH(req('/agent', 'PATCH', { auto_reply_enabled: true }));
    expect(withIdempotency).toHaveBeenCalledTimes(2);
  });
});

describe('agent', () => {
  it('GET has no key on the wire', async () => {
    const res = await agent.GET(req('/agent'));
    expect(res.status).toBe(200);
    const text = JSON.stringify(await json(res));
    expect(text).not.toContain('SECRET');
    expect(text).toContain('"has_key":true');
  });

  it('PATCH with api_key or is_active → 400', async () => {
    for (const body of [{ api_key: 'sk-x' }, { is_active: false }]) {
      const res = await agent.PATCH(req('/agent', 'PATCH', body));
      expect(res.status).toBe(400);
    }
    expect(fake.writes).toEqual([]);
  });

  it('PATCH with a model the provider does not have → 422 validation_failed on model (Q-15)', async () => {
    const { AiError } = await import('@/lib/ai/types');
    validateAiCredentials.mockRejectedValueOnce(
      new AiError('OpenAI API error (404)', {
        code: 'provider_error',
        upstreamStatus: 404,
      } as ConstructorParameters<typeof AiError>[1])
    );
    const res = await agent.PATCH(req('/agent', 'PATCH', { model: 'gpt-x' }));
    expect(res.status).toBe(422);
    const body = await json(res);
    expect(body.error.code).toBe('validation_failed');
    expect(body.error.details.issues).toEqual([
      { path: 'model', message: expect.any(String) },
    ]);
    expect(fake.writes).toEqual([]);
  });

  it('PATCH whose provider check fails for real → 502 provider_error', async () => {
    const { AiError } = await import('@/lib/ai/types');
    validateAiCredentials.mockRejectedValueOnce(
      new AiError('OpenAI rate limit reached', { code: 'rate_limited' })
    );
    const res = await agent.PATCH(req('/agent', 'PATCH', { model: 'gpt-x' }));
    expect(res.status).toBe(502);
    expect((await json(res)).error.code).toBe('provider_error');
  });

  it('restoring another account version → 404', async () => {
    const res = await restore.POST(
      req(`/agent/prompt-versions/${VER_B}/restore`, 'POST'),
      params(VER_B)
    );
    expect(res.status).toBe(404);
    expect((await json(res)).error.code).toBe('not_found');
  });
});

describe('agent/test', () => {
  it('pays the per-account aiDraftAccount budget (shared with the playground)', async () => {
    h.draftLimited = true;
    const res = await test.POST(
      req('/agent/test', 'POST', {
        messages: [{ role: 'user', content: 'oi' }],
      })
    );
    expect(res.status).toBe(429);
    expect(checkRateLimit.mock.calls[0][0]).toBe(`ai-playground-acct:${A}`);
    expect(composeAgentTurn).not.toHaveBeenCalled();
  });

  it('runs one simulated turn', async () => {
    loadAiConfig.mockResolvedValueOnce({ toolsConfig: {} });
    composeAgentTurn.mockResolvedValueOnce({
      systemPrompt: 's',
      messages: [],
      sources: [],
      tools: [],
      toolContext: null,
    });
    generateReply.mockResolvedValueOnce({
      text: 'Olá',
      handoff: false,
      usage: null,
    });
    const res = await test.POST(
      req('/agent/test', 'POST', {
        messages: [{ role: 'user', content: 'oi' }],
      })
    );
    expect(res.status).toBe(200);
    expect((await json(res)).data).toMatchObject({ reply: 'Olá', steps: 1 });
    expect(composeAgentTurn.mock.calls[0][0]).toMatchObject({
      mode: 'playground',
    });
  });
});

describe('knowledge', () => {
  it('list and get stay in the account and never show account_id', async () => {
    const list = await json(await documents.GET(req('/knowledge/documents')));
    expect(list.data.map((d: Row) => d.id)).toEqual([DOC_A]);
    expect(list.data[0]).not.toHaveProperty('account_id');
    expect(list.data[0]).not.toHaveProperty('created_by');
    expect(list.data[0]).not.toHaveProperty('content');
    const other = await document.GET(
      req(`/knowledge/documents/${DOC_B}`),
      params(DOC_B)
    );
    expect(other.status).toBe(404);
  });

  it('create → 201 and indexing scheduled for the new document', async () => {
    const res = await documents.POST(
      req('/knowledge/documents', 'POST', {
        source_type: 'text',
        title: 'Prices',
        content: 'Plan X',
      })
    );
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.data).toMatchObject({ title: 'Prices', status: 'pending' });
    expect(scheduleIndexing).toHaveBeenCalledWith(A, [body.data.id]);
  });

  it('another account document: PATCH / DELETE / reindex → 404', async () => {
    const p = await document.PATCH(
      req(`/knowledge/documents/${DOC_B}`, 'PATCH', { title: 'x' }),
      params(DOC_B)
    );
    const d = await document.DELETE(
      req(`/knowledge/documents/${DOC_B}`, 'DELETE'),
      params(DOC_B)
    );
    const r = await reindex.POST(
      req(`/knowledge/documents/${DOC_B}/reindex`, 'POST'),
      params(DOC_B)
    );
    expect([p.status, d.status, r.status]).toEqual([404, 404, 404]);
    expect(
      fake.tables.ai_knowledge_documents.find((x) => x.id === DOC_B)
    ).toMatchObject({ title: 'Of B', status: 'ready' });
    expect(scheduleIndexing).not.toHaveBeenCalled();
  });

  it('reindex queues and schedules', async () => {
    const res = await reindex.POST(
      req(`/knowledge/documents/${DOC_A}/reindex`, 'POST'),
      params(DOC_A)
    );
    expect(res.status).toBe(200);
    expect(scheduleIndexing).toHaveBeenCalledWith(A, [DOC_A]);
  });
});

describe('examples', () => {
  it('another account example: PATCH and DELETE → 404', async () => {
    const p = await example.PATCH(
      req(`/agent/examples/${EX_B}`, 'PATCH', { status: 'approved' }),
      params(EX_B)
    );
    const d = await example.DELETE(
      req(`/agent/examples/${EX_B}`, 'DELETE'),
      params(EX_B)
    );
    expect([p.status, d.status]).toEqual([404, 404]);
  });
});

describe('tools', () => {
  it('unknown tool → 400 unknown_tool', async () => {
    const res = await tools.PATCH(
      req('/agent/tools', 'PATCH', { tools: { send_email: { enabled: true } } })
    );
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error.code).toBe('unknown_tool');
    expect(body.error.details).toEqual({ tools: ['send_email'] });
  });
});
