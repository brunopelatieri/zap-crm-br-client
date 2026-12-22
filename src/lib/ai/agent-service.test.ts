import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 F3: o serviço do agente contra um banco em memória com DUAS
// contas, como a v1 o usa (service_role, sem RLS): os filtros aplicados de
// verdade provam que nada alcança a outra conta. Mockados: o provedor
// (validação, geração, composição), a leitura cifrada da config de teste,
// a cifra e o registro de atividade.

const h = vi.hoisted(() => ({
  validate: vi.fn(),
  catalog: vi.fn<() => Promise<{ id: string }[]>>(),
  compose: vi.fn(),
  generate: vi.fn(),
  loadAiConfig: vi.fn(),
  activity: vi.fn<(...a: unknown[]) => Promise<void>>(async () => {}),
}));

vi.mock('./validate', () => ({ validateAiCredentials: h.validate }));
vi.mock('./openrouter-models', () => ({ getOpenRouterModels: h.catalog }));
vi.mock('./compose', () => ({ composeAgentTurn: h.compose }));
vi.mock('./generate', () => ({ generateReply: h.generate }));
vi.mock('./config', () => ({ loadAiConfig: h.loadAiConfig }));
vi.mock('@/lib/activity/record', () => ({ recordActivity: h.activity }));
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (s: string) => {
    if (!s.startsWith('enc:')) throw new Error('bad cipher');
    return s.slice(4);
  },
}));

import { fakeDb, type Row } from './tools/test-fake-db';
import {
  getAgentSettings,
  getAgentTools,
  listPromptVersions,
  parseAgentSettingsPatch,
  parseAgentTestBody,
  parseAgentToolsPatch,
  restorePromptVersion,
  testAgent,
  updateAgentSettings,
  updateAgentTools,
  writeToolsTurnedOn,
} from './agent-service';
import { AiError } from './types';
import type { ServiceCtx } from '@/lib/service/types';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const CFG_A = 'aaaaaaaa-9999-4000-8000-000000000001';
const CFG_B = 'bbbbbbbb-9999-4000-8000-000000000002';
const MEMBER_A = 'aaaaaaaa-7777-4000-8000-000000000001';
const MEMBER_B = 'bbbbbbbb-7777-4000-8000-000000000002';
const TAG_A = 'aaaaaaaa-2222-4000-8000-000000000001';
const TAG_B = 'bbbbbbbb-2222-4000-8000-000000000002';
const VER_A = 'aaaaaaaa-8888-4000-8000-000000000001';
const VER_B = 'bbbbbbbb-8888-4000-8000-000000000002';

const SECRET = 'enc:sk-live-SECRET-VALUE';
const EMB_SECRET = 'enc:emb-SECRET-VALUE';

function config(accountId: string, id: string, over: Row = {}): Row {
  return {
    id,
    account_id: accountId,
    provider: 'openai',
    model: 'gpt-4o-mini',
    system_prompt: 'Be nice.',
    is_active: false,
    auto_reply_enabled: false,
    auto_reply_max_per_conversation: 3,
    handoff_agent_id: null,
    embeddings_provider: 'openai',
    provider_options: {},
    updated_at: '2026-12-01T00:00:00Z',
    api_key: SECRET,
    embeddings_api_key: EMB_SECRET,
    tools_config: {},
    ...over,
  };
}

function seed(): Record<string, Row[]> {
  return {
    ai_configs: [config(A, CFG_A), config(B, CFG_B, { model: 'b-model' })],
    profiles: [
      { user_id: MEMBER_A, account_id: A },
      { user_id: MEMBER_B, account_id: B },
    ],
    ai_prompt_versions: [
      {
        id: VER_A,
        account_id: A,
        system_prompt: 'Old prompt A',
        note: null,
        source: 'panel',
        created_by: null,
        created_at: '2026-11-01T00:00:00Z',
      },
      {
        id: VER_B,
        account_id: B,
        system_prompt: 'Prompt of B',
        note: null,
        source: 'panel',
        created_by: null,
        created_at: '2026-11-01T00:00:00Z',
      },
    ],
    tags: [
      { id: TAG_A, account_id: A },
      { id: TAG_B, account_id: B },
    ],
    pipelines: [],
    pipeline_stages: [],
    custom_fields: [],
    ai_custom_tools: [
      {
        id: 'ct-a',
        account_id: A,
        name: 'crm_lookup',
        description: 'Looks up the customer in the CRM',
        input_schema: { type: 'object' },
        url: 'https://api.example.com/lookup?region=br',
        method: 'GET',
        risk: 'read',
        header_names: ['Authorization'],
        headers_encrypted: 'enc:Bearer TOP-SECRET-HEADER',
        timeout_ms: 8000,
        is_active: true,
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
      {
        id: 'ct-b',
        account_id: B,
        name: 'other_tool',
        description: 'Tool of the other account',
        input_schema: {},
        url: 'https://b.example.com/x',
        method: 'POST',
        risk: 'write',
        header_names: [],
        headers_encrypted: null,
        timeout_ms: 8000,
        is_active: true,
        created_at: '2026-11-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
    ],
  };
}

function apiCtx(db: ServiceCtx['db'], accountId = A): ServiceCtx {
  return {
    db,
    accountId,
    actor: {
      kind: 'api',
      apiKeyId: 'key-1',
      apiKeyName: 'Zapier',
      auditUserId: 'owner-a',
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('getAgentSettings', () => {
  it('never returns a key — only whether there is one', async () => {
    const { db } = fakeDb(seed());
    const out = await getAgentSettings(apiCtx(db));
    const wire = JSON.stringify(out);
    expect(wire).not.toContain('SECRET');
    expect(wire).not.toContain('api_key"');
    expect(out).toMatchObject({
      provider: 'openai',
      model: 'gpt-4o-mini',
      has_key: true,
      has_embeddings_key: true,
      is_active: false,
    });
  });

  it('only reads its own account; none configured → 409 not_configured', async () => {
    const tables = seed();
    tables.ai_configs = tables.ai_configs.filter((r) => r.account_id === B);
    const { db } = fakeDb(tables);
    await expect(getAgentSettings(apiCtx(db))).rejects.toMatchObject({
      code: 'not_configured',
      status: 409,
    });
  });
});

describe('parseAgentSettingsPatch', () => {
  it.each([
    [{ api_key: 'x' }, /dashboard/],
    [{ provider: 'anthropic' }, /dashboard/],
    [{ is_active: true }, /master switch/],
    [{ embeddings_api_key: 'x' }, /dashboard/],
    [{ temperature: 1 }, /not a known field/],
    [{}, /Nothing to update/],
    [{ auto_reply_max_per_conversation: 0 }, /1 to 20/],
    [{ auto_reply_max_per_conversation: 2.5 }, /1 to 20/],
    [{ auto_reply_enabled: 'yes' }, /boolean/],
    [{ model: '  ' }, /non-empty/],
    [{ handoff_agent_id: 'not-a-uuid' }, /member/],
  ])('refuses %j with 400', (body, message) => {
    expect(() => parseAgentSettingsPatch(body)).toThrow(message);
    try {
      parseAgentSettingsPatch(body);
    } catch (err) {
      expect(err).toMatchObject({ code: 'bad_request', status: 400 });
    }
  });

  it('trims the prompt; empty prompt clears it; null handoff = queue', () => {
    expect(
      parseAgentSettingsPatch({
        system_prompt: '  Hi  ',
        handoff_agent_id: null,
      })
    ).toEqual({ system_prompt: 'Hi', handoff_agent_id: null });
    expect(parseAgentSettingsPatch({ system_prompt: '   ' })).toEqual({
      system_prompt: null,
    });
  });
});

describe('updateAgentSettings', () => {
  it('changes only its account, records an api prompt version and the activity (no prompt text)', async () => {
    const { db, tables } = fakeDb(seed());
    const out = await updateAgentSettings(apiCtx(db), {
      system_prompt: 'New prompt',
      auto_reply_enabled: true,
    });
    expect(out.system_prompt).toBe('New prompt');
    expect(out.auto_reply_enabled).toBe(true);
    expect(tables.ai_configs.find((r) => r.account_id === B)).toMatchObject({
      system_prompt: 'Be nice.',
      auto_reply_enabled: false,
    });
    const version = tables.ai_prompt_versions.find(
      (r) => r.system_prompt === 'New prompt'
    );
    expect(version).toMatchObject({
      account_id: A,
      source: 'api',
      created_by: null,
    });
    expect(h.validate).not.toHaveBeenCalled();
    const entry = h.activity.mock.calls[0][1] as Record<string, unknown>;
    expect(entry).toMatchObject({
      accountId: A,
      action: 'ai.config_updated',
      actor: { kind: 'api', keyId: 'key-1', keyName: 'Zapier' },
      metadata: {
        fields: ['system_prompt', 'auto_reply_enabled'],
        auto_reply_enabled: true,
      },
    });
    expect(JSON.stringify(entry)).not.toContain('New prompt');
  });

  it('same values → nothing written, no version, no activity', async () => {
    const { db, writes } = fakeDb(seed());
    await updateAgentSettings(apiCtx(db), {
      system_prompt: ' Be nice. ',
      model: 'gpt-4o-mini',
    });
    expect(writes).toEqual([]);
    expect(h.activity).not.toHaveBeenCalled();
  });

  it('a new model is checked with the provider using the stored key', async () => {
    const { db } = fakeDb(seed());
    h.validate.mockResolvedValueOnce(undefined);
    await updateAgentSettings(apiCtx(db), { model: 'gpt-4.1' });
    expect(h.validate).toHaveBeenCalledWith({
      provider: 'openai',
      model: 'gpt-4.1',
      apiKey: 'sk-live-SECRET-VALUE',
    });
  });

  it('provider refusal → 502 provider_error with a generic message, nothing written', async () => {
    const { db, writes } = fakeDb(seed());
    h.validate.mockRejectedValueOnce(
      new AiError('raw body {"user_id":"u-123"}', { code: 'invalid_model' })
    );
    const err = await updateAgentSettings(apiCtx(db), {
      model: 'nope',
    }).catch((e: unknown) => e);
    expect(err).toMatchObject({
      code: 'provider_error',
      status: 502,
      details: { reason: 'invalid_model' },
    });
    expect((err as Error).message).not.toContain('user_id');
    expect(writes).toEqual([]);
  });

  it('OpenAI/Anthropic answer 404 for the model → 422 validation_failed on model (Q-15), nothing written', async () => {
    const { db, writes } = fakeDb(seed());
    h.validate.mockRejectedValueOnce(
      new AiError('OpenAI API error (404)', {
        code: 'provider_error',
        upstreamStatus: 404,
      } as ConstructorParameters<typeof AiError>[1])
    );
    const err = await updateAgentSettings(apiCtx(db), {
      model: 'gpt-nope',
    }).catch((e: unknown) => e);
    expect(err).toMatchObject({
      code: 'validation_failed',
      status: 422,
      details: { issues: [{ path: 'model' }] },
    });
    expect(writes).toEqual([]);
  });

  it('a provider 5xx stays 502 provider_error (Q-15)', async () => {
    const { db } = fakeDb(seed());
    h.validate.mockRejectedValueOnce(
      new AiError('OpenAI API error (503)', {
        code: 'provider_error',
        upstreamStatus: 503,
      } as ConstructorParameters<typeof AiError>[1])
    );
    await expect(
      updateAgentSettings(apiCtx(db), { model: 'gpt-4.1' })
    ).rejects.toMatchObject({ code: 'provider_error', status: 502 });
  });

  describe('OpenRouter: the model is checked against the catalog (Q-15)', () => {
    const openrouter = () => {
      const tables = seed();
      tables.ai_configs[0].provider = 'openrouter';
      tables.ai_configs[0].model = 'anthropic/claude-haiku-5.5';
      return fakeDb(tables);
    };
    const CATALOG = [
      { id: 'anthropic/claude-haiku-5.5' },
      { id: 'openai/gpt-4.1' },
      { id: 'meta-llama/llama-4:free' },
    ];

    it('unknown model → 422 validation_failed on model, key not spent, nothing written', async () => {
      const { db, writes } = openrouter();
      h.catalog.mockResolvedValueOnce(CATALOG).mockResolvedValueOnce(CATALOG);
      const err = await updateAgentSettings(apiCtx(db), {
        model: 'openai/gpt-nope',
      }).catch((e: unknown) => e);
      expect(err).toMatchObject({
        code: 'validation_failed',
        status: 422,
        details: { issues: [{ path: 'model' }] },
      });
      expect(h.validate).not.toHaveBeenCalled();
      expect(writes).toEqual([]);
    });

    it('a catalog model (or a routing variant of one) is saved', async () => {
      for (const model of ['openai/gpt-4.1', 'openai/gpt-4.1:nitro']) {
        const { db, writes } = openrouter();
        h.catalog.mockResolvedValueOnce(CATALOG);
        h.validate.mockResolvedValueOnce(undefined);
        const out = await updateAgentSettings(apiCtx(db), { model });
        expect(out.model).toBe(model);
        expect(writes.length).toBeGreaterThan(0);
      }
    });

    it('a model missing from the cached copy is re-checked against a fresh one before refusing', async () => {
      const { db } = openrouter();
      h.catalog
        .mockResolvedValueOnce(CATALOG)
        .mockResolvedValueOnce([...CATALOG, { id: 'vendor/just-released' }]);
      h.validate.mockResolvedValueOnce(undefined);
      const out = await updateAgentSettings(apiCtx(db), {
        model: 'vendor/just-released',
      });
      expect(out.model).toBe('vendor/just-released');
      expect(h.catalog).toHaveBeenCalledTimes(2);
      // The second read asks for a copy at most a few minutes old.
      expect(h.catalog.mock.calls[1]).toEqual([
        expect.any(Number),
        expect.any(Number),
      ]);
    });

    it('catalog unavailable → saved without the check (fails open)', async () => {
      const { db } = openrouter();
      h.catalog.mockRejectedValueOnce(new Error('catalog status 503'));
      h.validate.mockResolvedValueOnce(undefined);
      vi.spyOn(console, 'warn').mockImplementationOnce(() => {});
      const out = await updateAgentSettings(apiCtx(db), {
        model: 'some/new-model',
      });
      expect(out.model).toBe('some/new-model');
    });

    it('OpenAI and Anthropic do not read the OpenRouter catalog', async () => {
      const { db } = fakeDb(seed());
      h.validate.mockResolvedValueOnce(undefined);
      await updateAgentSettings(apiCtx(db), { model: 'gpt-4.1' });
      expect(h.catalog).not.toHaveBeenCalled();
    });
  });

  it('an unreadable stored key → 409 not_configured', async () => {
    const tables = seed();
    tables.ai_configs[0].api_key = 'garbage';
    const { db } = fakeDb(tables);
    await expect(
      updateAgentSettings(apiCtx(db), { model: 'gpt-4.1' })
    ).rejects.toMatchObject({ code: 'not_configured', status: 409 });
  });

  it('handoff to a member of another account → 400 invalid_reference', async () => {
    const { db } = fakeDb(seed());
    await expect(
      updateAgentSettings(apiCtx(db), { handoff_agent_id: MEMBER_B })
    ).rejects.toMatchObject({ code: 'invalid_reference', status: 400 });
    const out = await updateAgentSettings(apiCtx(db), {
      handoff_agent_id: MEMBER_A,
    });
    expect(out.handoff_agent_id).toBe(MEMBER_A);
  });

  it('without a configuration → 409 not_configured (the API never creates it)', async () => {
    const tables = seed();
    tables.ai_configs = [];
    const { db, writes } = fakeDb(tables);
    await expect(
      updateAgentSettings(apiCtx(db), { auto_reply_enabled: true })
    ).rejects.toMatchObject({ code: 'not_configured' });
    expect(writes).toEqual([]);
  });
});

describe('prompt versions', () => {
  it('lists only the account versions', async () => {
    const { db } = fakeDb(seed());
    const list = await listPromptVersions(apiCtx(db));
    expect(list.map((v) => v.id)).toEqual([VER_A]);
  });

  it('another account version → 404, nothing written', async () => {
    const { db, writes } = fakeDb(seed());
    await expect(
      restorePromptVersion(apiCtx(db), { id: VER_B })
    ).rejects.toMatchObject({ code: 'not_found', status: 404 });
    expect(writes).toEqual([]);
  });

  it('restores as a new version noted with its origin', async () => {
    const { db, tables } = fakeDb(seed());
    const out = await restorePromptVersion(apiCtx(db), { id: VER_A });
    expect(out.changed).toBe(true);
    expect(out.agent.system_prompt).toBe('Old prompt A');
    expect(tables.ai_prompt_versions.at(-1)).toMatchObject({
      account_id: A,
      note: `restore:${VER_A}`,
      source: 'api',
    });
    expect(h.activity.mock.calls[0][1]).toMatchObject({
      action: 'ai.prompt_restored',
      metadata: { version_id: VER_A },
    });
  });

  it('same text as the live prompt → changed false, nothing written', async () => {
    const tables = seed();
    tables.ai_configs[0].system_prompt = 'Old prompt A';
    const { db, writes } = fakeDb(tables);
    const out = await restorePromptVersion(apiCtx(db), { id: VER_A });
    expect(out.changed).toBe(false);
    expect(writes).toEqual([]);
  });
});

describe('agent tools', () => {
  it('GET lists the catalog and the account HTTP tools without any secret', async () => {
    const { db } = fakeDb(seed());
    const out = await getAgentTools(apiCtx(db));
    expect(out.tools.every((t) => t.enabled === false)).toBe(true);
    expect(out.http_tools).toHaveLength(1);
    expect(out.http_tools[0]).toMatchObject({
      name: 'crm_lookup',
      url: 'https://api.example.com/…',
      has_headers: true,
    });
    const wire = JSON.stringify(out);
    expect(wire).not.toContain('TOP-SECRET');
    expect(wire).not.toContain('headers_encrypted');
    expect(wire).not.toContain('region=br');
    // The path can be the secret of a webhook URL: origin only.
    expect(wire).not.toContain('/lookup');
    expect(wire).not.toContain('other_tool');
  });

  it('PATCH merges per tool and keeps the other tools as they were', async () => {
    const tables = seed();
    tables.ai_configs[0].tools_config = {
      search_knowledge: { enabled: true },
      add_contact_tags: { enabled: false, tag_ids: [TAG_A] },
    };
    const { db } = fakeDb(tables);
    const out = await updateAgentTools(apiCtx(db), {
      add_contact_tags: { enabled: true },
    });
    const byKey = Object.fromEntries(out.tools.map((t) => [t.key, t]));
    expect(byKey.search_knowledge.enabled).toBe(true);
    expect(byKey.add_contact_tags).toMatchObject({
      enabled: true,
      tag_ids: [TAG_A],
    });
    expect(h.activity.mock.calls[0][1]).toMatchObject({
      action: 'ai.tools_updated',
      metadata: { tools: ['add_contact_tags'], enabled: ['add_contact_tags'] },
    });
  });

  it('an allow-list id of another account → 400 invalid_reference, nothing written', async () => {
    const { db, writes } = fakeDb(seed());
    await expect(
      updateAgentTools(apiCtx(db), {
        add_contact_tags: { enabled: true, tag_ids: [TAG_B] },
      })
    ).rejects.toMatchObject({ code: 'invalid_reference', status: 400 });
    expect(writes).toEqual([]);
  });

  it('without a configuration → 409 not_configured', async () => {
    const tables = seed();
    tables.ai_configs = [];
    const { db } = fakeDb(tables);
    await expect(getAgentTools(apiCtx(db))).rejects.toMatchObject({
      code: 'not_configured',
    });
  });

  it('parse: unknown tool (an HTTP tool name included) → 400 unknown_tool', () => {
    expect(() =>
      parseAgentToolsPatch({ tools: { crm_lookup: { enabled: true } } })
    ).toThrow(expect.objectContaining({ code: 'unknown_tool', status: 400 }));
  });

  it('parse: entries the engine would drop are refused, not silently lost', () => {
    expect(() =>
      parseAgentToolsPatch({
        tools: { get_contact_profile: { visible_fields: ['emial'] } },
      })
    ).toThrow(/invalid entries: emial/);
    expect(() =>
      parseAgentToolsPatch({ tools: { add_contact_tags: { color: 'x' } } })
    ).toThrow(/not a known field/);
    expect(
      parseAgentToolsPatch({
        tools: {
          get_contact_profile: {
            enabled: true,
            visible_fields: [' Email ', 'email', 'phone'],
          },
        },
      })
    ).toEqual({
      get_contact_profile: {
        enabled: true,
        visible_fields: ['email', 'phone'],
      },
    });
  });

  // SPEC 090 Q-16 — PATCH lia `tools_config`, mesclava e gravava o objeto
  // inteiro: de dois PATCH simultâneos, o segundo regravava a leitura de
  // antes do primeiro e uma das mudanças sumia (com 200 para as duas).
  describe('concurrency (Q-16)', () => {
    /**
     * The 029 trigger (`updated_at = now()` on every UPDATE), plus an
     * optional hook that runs right before each `tools_config` write — the
     * worst moment for another writer to land.
     */
    function withTrigger(
      db: ServiceCtx['db'],
      beforeWrite?: () => void
    ): ServiceCtx['db'] {
      let n = 0;
      const raw = db as unknown as {
        from: (t: string) => Record<string, unknown>;
        rpc: unknown;
      };
      return {
        rpc: raw.rpc,
        from: (t: string) => {
          const chain = raw.from(t);
          if (t !== 'ai_configs') return chain;
          const update = chain.update as (v: Row) => unknown;
          chain.update = (v: Row) => {
            beforeWrite?.();
            return update({
              ...v,
              updated_at: `2026-12-04T12:00:00.${String(++n).padStart(6, '0')}+00:00`,
            });
          };
          return chain;
        },
      } as unknown as ServiceCtx['db'];
    }

    it('two simultaneous PATCHes on different tools: both changes are kept', async () => {
      const fake = fakeDb(seed());
      const db = withTrigger(fake.db);
      await Promise.all([
        updateAgentTools(apiCtx(db), { search_knowledge: { enabled: true } }),
        updateAgentTools(apiCtx(db), {
          add_contact_tags: { enabled: true, tag_ids: [TAG_A] },
        }),
      ]);
      const stored = fake.tables.ai_configs.find((r) => r.id === CFG_A)!
        .tools_config as Record<string, { enabled?: boolean }>;
      expect(stored.search_knowledge?.enabled).toBe(true);
      expect(stored.add_contact_tags?.enabled).toBe(true);
      // The other account is untouched.
      expect(
        fake.tables.ai_configs.find((r) => r.id === CFG_B)!.tools_config
      ).toEqual({});
    });

    it('the write carries the updated_at that was read', async () => {
      const fake = fakeDb(seed());
      await updateAgentTools(apiCtx(fake.db), {
        search_knowledge: { enabled: true },
      });
      const write = fake.writes.find((w) => w.table === 'ai_configs')!;
      expect(write.filters).toContainEqual({
        op: 'eq',
        column: 'updated_at',
        value: '2026-12-01T00:00:00Z',
      });
    });

    it('losing twice → 409 invalid_state (reason: modified), the patch not applied', async () => {
      const fake = fakeDb(seed());
      const row = fake.tables.ai_configs.find((r) => r.id === CFG_A)!;
      let other = 0;
      // Another writer lands right before every attempt of this request.
      const db = withTrigger(fake.db, () => {
        row.updated_at = `2026-12-04T13:00:00.${String(++other).padStart(6, '0')}+00:00`;
      });
      await expect(
        updateAgentTools(apiCtx(db), { search_knowledge: { enabled: true } })
      ).rejects.toMatchObject({
        code: 'invalid_state',
        status: 409,
        details: { reason: 'modified' },
      });
      expect(row.tools_config).toEqual({});
      expect(other).toBe(2);
      expect(h.activity).not.toHaveBeenCalled();
    });

    it('configuration deleted in between → 409 not_configured', async () => {
      const fake = fakeDb(seed());
      const db = withTrigger(fake.db, () => {
        fake.tables.ai_configs = fake.tables.ai_configs.filter(
          (r) => r.id !== CFG_A
        );
      });
      await expect(
        updateAgentTools(apiCtx(db), { search_knowledge: { enabled: true } })
      ).rejects.toMatchObject({ code: 'not_configured', status: 409 });
    });
  });

  it('writeToolsTurnedOn: only write tools switched from off to on', () => {
    expect(
      writeToolsTurnedOn(
        { create_deal: { enabled: true } },
        {
          create_deal: { enabled: true },
          add_contact_tags: { enabled: true },
          search_knowledge: { enabled: true },
          remove_contact_tags: { enabled: false },
        }
      )
    ).toEqual(['add_contact_tags']);
  });
});

describe('testAgent', () => {
  it('parse: roles, content and the last turn from the user', () => {
    expect(() => parseAgentTestBody({ messages: [] })).toThrow(/non-empty/);
    expect(() =>
      parseAgentTestBody({ messages: [{ role: 'system', content: 'x' }] })
    ).toThrow(/role/);
    expect(() =>
      parseAgentTestBody({ messages: [{ role: 'assistant', content: 'x' }] })
    ).toThrow(/last item/);
    const many = Array.from({ length: 25 }, (_, i) => ({
      role: i % 2 ? 'assistant' : 'user',
      content: `m${i}`,
    }));
    expect(parseAgentTestBody({ messages: many })).toHaveLength(20);
  });

  it('runs the playground turn with the service-role client and maps the result', async () => {
    const { db } = fakeDb(seed());
    const cfg = { provider: 'openai', toolsConfig: {} };
    h.loadAiConfig.mockResolvedValueOnce(cfg);
    h.compose.mockResolvedValueOnce({
      systemPrompt: 'sys',
      messages: [{ role: 'user', content: 'oi' }],
      sources: [{ chunkId: 'c1', documentId: 'd1', title: 'FAQ', score: 1 }],
      tools: [],
      toolContext: null,
    });
    h.generate.mockResolvedValueOnce({
      text: 'Olá!',
      handoff: false,
      usage: null,
      steps: 2,
      toolCalls: [
        {
          step: 1,
          name: 'create_deal',
          arguments: { title: 'x' },
          status: 'simulated',
          durationMs: 3,
          risk: 'write',
        },
      ],
    });
    const out = await testAgent(apiCtx(db), {
      messages: [{ role: 'user', content: 'oi' }],
    });
    expect(h.loadAiConfig).toHaveBeenCalledWith(db, A, {
      requireActive: false,
    });
    expect(h.compose.mock.calls[0][0]).toMatchObject({
      db,
      accountId: A,
      mode: 'playground',
    });
    expect(out).toEqual({
      reply: 'Olá!',
      handoff: false,
      sources: [{ chunk_id: 'c1', document_id: 'd1', title: 'FAQ', score: 1 }],
      tool_calls: [
        {
          step: 1,
          name: 'create_deal',
          arguments: { title: 'x' },
          status: 'simulated',
          risk: 'write',
        },
      ],
      steps: 2,
    });
  });

  it('not configured / unreadable key → 409; provider failure → 502', async () => {
    const { db } = fakeDb(seed());
    const msgs = { messages: [{ role: 'user' as const, content: 'oi' }] };
    h.loadAiConfig.mockResolvedValueOnce(null);
    await expect(testAgent(apiCtx(db), msgs)).rejects.toMatchObject({
      code: 'not_configured',
    });
    h.loadAiConfig.mockRejectedValueOnce(new Error('decrypt'));
    await expect(testAgent(apiCtx(db), msgs)).rejects.toMatchObject({
      code: 'not_configured',
    });
    // A failed read is not an unreadable key: 500, never "re-enter it".
    h.loadAiConfig.mockRejectedValueOnce({
      code: '57014',
      details: null,
      message: 'canceling statement due to statement timeout',
    });
    await expect(testAgent(apiCtx(db), msgs)).rejects.toMatchObject({
      code: 'internal',
      status: 500,
    });
    // SPEC 092 D-13: `loadAiConfig` now throws a typed AiError.
    h.loadAiConfig.mockRejectedValueOnce(
      new AiError('Could not load the AI configuration.', {
        code: 'database_error',
        status: 500,
      })
    );
    await expect(testAgent(apiCtx(db), msgs)).rejects.toMatchObject({
      code: 'internal',
      status: 500,
    });
    h.loadAiConfig.mockRejectedValueOnce(
      new AiError('Stored API key could not be decrypted.', {
        code: 'key_decrypt_failed',
        status: 400,
      })
    );
    await expect(testAgent(apiCtx(db), msgs)).rejects.toMatchObject({
      code: 'not_configured',
    });
    h.loadAiConfig.mockResolvedValueOnce({ toolsConfig: {} });
    h.compose.mockResolvedValueOnce({ sources: [], messages: [], tools: [] });
    h.generate.mockRejectedValueOnce(
      new AiError('boom', { code: 'rate_limited', status: 429 })
    );
    await expect(testAgent(apiCtx(db), msgs)).rejects.toMatchObject({
      code: 'provider_error',
      status: 502,
      details: { reason: 'rate_limited' },
    });
  });
});
