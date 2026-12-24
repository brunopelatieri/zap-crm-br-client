import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('o teste deve injetar o db');
  },
}));
vi.mock('@/lib/whatsapp/encryption', () => ({
  encrypt: (v: string) => `enc:${v}`,
  decrypt: (v: string) => {
    if (!v.startsWith('enc:')) throw new Error('bad decrypt');
    return v.slice(4);
  },
}));
const validateAiCredentials = vi.fn();
vi.mock('@/lib/ai/validate', () => ({
  validateAiCredentials: (...a: unknown[]) => validateAiCredentials(...a),
}));
const embedTexts = vi.fn();
vi.mock('@/lib/ai/embeddings', async (orig) => ({
  ...(await orig<typeof import('@/lib/ai/embeddings')>()),
  embedTexts: (...a: unknown[]) => embedTexts(...a),
}));
const generateReply = vi.fn();
vi.mock('@/lib/ai/generate', () => ({
  generateReply: (...a: unknown[]) => generateReply(...a),
}));

import { AiError } from '@/lib/ai/types';

import {
  getAssistantAdminState,
  parseAssistantConfigPatch,
  parseProviderTest,
  testAssistantProvider,
  updateAssistantConfig,
} from './config-service';
import { apiAdminCtx, consoleAdminCtx } from './context';
import { makeFakeDb, type RecordedOp } from './test-support';

const OWNER = { email: 'dono@zap.com', userId: 'u1' };
const SECRET_CHAT = 'sk-or-CHAT-SECRET-123';
const SECRET_EMB = 'sk-EMB-SECRET-456';

const STORED = {
  provider: 'openrouter',
  model: 'anthropic/claude-haiku-5.5',
  api_key: `enc:${SECRET_CHAT}`,
  embeddings_provider: 'openai',
  embeddings_api_key: `enc:${SECRET_EMB}`,
  system_prompt: 'Prompt secreto do produto.',
  is_active: false,
  daily_token_budget: 500000,
  provider_options: {},
  updated_at: '2026-12-09T10:00:00Z',
};

function setup(row: Record<string, unknown> | null = STORED) {
  const fake = makeFakeDb((op: RecordedOp) => {
    if (op.table === 'platform_assistant_config' && op.op === 'select') {
      return { data: row };
    }
    return { data: null };
  });
  return { ...fake, ctx: consoleAdminCtx(fake.db, OWNER) };
}

beforeEach(() => {
  validateAiCredentials.mockReset().mockResolvedValue(undefined);
  embedTexts.mockReset().mockResolvedValue([[0.1]]);
  generateReply.mockReset().mockResolvedValue({ text: 'OK' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('parseAssistantConfigPatch', () => {
  it('corpo vazio, campo desconhecido e não-objeto são 400', () => {
    for (const body of [{}, { foo: 1 }, null, [], 'x']) {
      const r = parseAssistantConfigPatch(body);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.status).toBe(400);
    }
  });

  it('valida provedor, modelo, orçamento e booleanos', () => {
    expect(parseAssistantConfigPatch({ provider: 'x' })).toMatchObject({
      ok: false,
      code: 'invalid_provider',
    });
    expect(parseAssistantConfigPatch({ model: '  ' })).toMatchObject({
      code: 'invalid_model',
    });
    expect(parseAssistantConfigPatch({ daily_token_budget: 0 })).toMatchObject({
      code: 'invalid_budget',
    });
    expect(
      parseAssistantConfigPatch({ daily_token_budget: 1.5 })
    ).toMatchObject({ code: 'invalid_budget' });
    expect(parseAssistantConfigPatch({ is_active: 'sim' })).toMatchObject({
      ok: false,
    });
    expect(parseAssistantConfigPatch({ api_key: '' })).toMatchObject({
      code: 'invalid_key',
    });
  });

  it('aceita o conjunto válido; embeddings_api_key null apaga', () => {
    const r = parseAssistantConfigPatch({
      provider: 'openrouter',
      model: ' m ',
      api_key: ' k ',
      embeddings_api_key: null,
      daily_token_budget: 1000,
      deny_data_collection: true,
      is_active: true,
    });
    expect(r).toEqual({
      ok: true,
      data: {
        provider: 'openrouter',
        model: 'm',
        api_key: 'k',
        embeddings_api_key: null,
        daily_token_budget: 1000,
        deny_data_collection: true,
        is_active: true,
      },
    });
  });
});

describe('getAssistantAdminState — a chave nunca sai', () => {
  it('devolve indicadores e padrões, sem chave nem texto cifrado', async () => {
    const { ctx } = setup();
    const state = await getAssistantAdminState(ctx);
    expect(state.hasKey).toBe(true);
    expect(state.hasEmbeddingsKey).toBe(true);
    expect(state.defaults.dailyTokenBudget).toBeGreaterThan(0);
    const json = JSON.stringify(state);
    expect(json).not.toContain(SECRET_CHAT);
    expect(json).not.toContain(SECRET_EMB);
    expect(json).not.toContain('enc:');
    expect(json).not.toContain('api_key');
  });

  it('sem linha = não configurado (A-18)', async () => {
    const { ctx } = setup(null);
    const state = await getAssistantAdminState(ctx);
    expect(state.configured).toBe(false);
    expect(state.active).toBe(false);
    expect(state.hasKey).toBe(false);
  });
});

describe('updateAssistantConfig', () => {
  it('ligar sem chave = 409 not_configured e nada é gravado', async () => {
    const { ctx, writes } = setup(null);
    const r = await updateAssistantConfig(ctx, { is_active: true });
    expect(r).toMatchObject({ ok: false, status: 409, code: 'not_configured' });
    expect(writes()).toHaveLength(0);
  });

  it('chave nova: valida no provedor, grava cifrada e não vaza na resposta nem na auditoria', async () => {
    const { ctx, writes, audits } = setup(null);
    const r = await updateAssistantConfig(ctx, {
      provider: 'openrouter',
      model: 'anthropic/claude-haiku-5.5',
      api_key: SECRET_CHAT,
      is_active: true,
    });
    expect(r.ok).toBe(true);
    expect(validateAiCredentials).toHaveBeenCalledWith({
      provider: 'openrouter',
      model: 'anthropic/claude-haiku-5.5',
      apiKey: SECRET_CHAT,
    });

    const upsert = writes().find(
      (o) => o.table === 'platform_assistant_config'
    )!;
    expect(upsert.op).toBe('upsert');
    expect(upsert.payload).toMatchObject({
      id: true,
      api_key: `enc:${SECRET_CHAT}`,
      is_active: true,
      updated_by: 'console:dono@zap.com',
    });

    const [audit] = audits();
    expect(audit.action).toBe('assistant.config.update');
    expect(audit.actor).toBe('console:dono@zap.com');
    expect(audit.payload).toMatchObject({
      keyChanged: true,
      embeddingsKeyChanged: false,
      isActive: true,
    });
    expect(JSON.stringify(audit)).not.toContain(SECRET_CHAT);
    expect(JSON.stringify(r)).not.toContain(SECRET_CHAT);
  });

  it('chave recusada pelo provedor = 400 e nada é gravado', async () => {
    validateAiCredentials.mockRejectedValue(
      new AiError('The provider rejected the key.', { code: 'invalid_key' })
    );
    const { ctx, writes } = setup(null);
    const r = await updateAssistantConfig(ctx, {
      provider: 'openai',
      model: 'gpt-x',
      api_key: SECRET_CHAT,
    });
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_key' });
    expect(writes()).toHaveLength(0);
    expect(JSON.stringify(r)).not.toContain(SECRET_CHAT);
  });

  it('erro inesperado do provedor não repassa o texto cru (pode conter a chave)', async () => {
    validateAiCredentials.mockRejectedValue(
      new Error(`401 for key ${SECRET_CHAT}`)
    );
    const { ctx } = setup(null);
    const r = await updateAssistantConfig(ctx, {
      provider: 'openai',
      model: 'gpt-x',
      api_key: SECRET_CHAT,
    });
    expect(r).toMatchObject({ ok: false, code: 'provider_check_failed' });
    expect(JSON.stringify(r)).not.toContain(SECRET_CHAT);
  });

  it('só orçamento: não revalida a chave gravada e não toca em api_key', async () => {
    const { ctx, writes, audits } = setup();
    const r = await updateAssistantConfig(ctx, { daily_token_budget: 900 });
    expect(r.ok).toBe(true);
    expect(validateAiCredentials).not.toHaveBeenCalled();
    const upsert = writes().find(
      (o) => o.table === 'platform_assistant_config'
    )!;
    expect(upsert.payload).not.toHaveProperty('api_key');
    expect(audits()[0].payload).toMatchObject({
      changedKeys: ['daily_token_budget'],
      keyChanged: false,
    });
  });

  it('trocar a chave de embeddings valida com embedTexts, recomenda reindexar e não vaza', async () => {
    const { ctx, audits } = setup();
    const r = await updateAssistantConfig(ctx, {
      embeddings_api_key: SECRET_EMB,
    });
    expect(r.ok).toBe(true);
    expect(embedTexts).toHaveBeenCalledTimes(1);
    if (r.ok) expect(r.data.reindexRecommended).toBe(true);
    expect(audits()[0].payload).toMatchObject({ embeddingsKeyChanged: true });
    expect(JSON.stringify(audits())).not.toContain(SECRET_EMB);
  });

  it('chave gravada ilegível + ligar = 400 stored_key_unreadable', async () => {
    const { ctx } = setup({ ...STORED, api_key: 'lixo-sem-prefixo' });
    const r = await updateAssistantConfig(ctx, { is_active: true });
    expect(r).toMatchObject({ ok: false, code: 'stored_key_unreadable' });
  });

  it('falha ao gravar = 500 sem detalhe', async () => {
    const fake = makeFakeDb((op) =>
      op.op === 'upsert'
        ? { error: { code: 'XX', message: 'detalhe interno' } }
        : { data: STORED }
    );
    const r = await updateAssistantConfig(consoleAdminCtx(fake.db, OWNER), {
      daily_token_budget: 10,
    });
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(JSON.stringify(r)).not.toContain('detalhe interno');
  });
});

describe('testAssistantProvider', () => {
  it('parseProviderTest aceita vazio e rejeita campo desconhecido', () => {
    expect(parseProviderTest(undefined)).toEqual({ ok: true, data: {} });
    expect(parseProviderTest({ x: 1 })).toMatchObject({ ok: false });
    expect(parseProviderTest({ provider: 'nope' })).toMatchObject({
      code: 'invalid_provider',
    });
  });

  it('sem chave gravada nem informada = 400', async () => {
    const { ctx } = setup(null);
    const r = await testAssistantProvider(ctx, {});
    expect(r).toMatchObject({ ok: false, code: 'invalid_key' });
  });

  it('usa a chave gravada, faz o ping no OpenRouter e não grava nada nem devolve a chave', async () => {
    const { ctx, writes } = setup();
    const r = await testAssistantProvider(ctx, {});
    expect(r.ok).toBe(true);
    expect(validateAiCredentials).toHaveBeenCalledWith({
      provider: 'openrouter',
      model: 'anthropic/claude-haiku-5.5',
      apiKey: SECRET_CHAT,
    });
    expect(generateReply).toHaveBeenCalledTimes(1);
    // Nada de configuração gravada: só a linha de auditoria do teste (F4B-4).
    expect(writes().map((o) => o.table)).toEqual(['platform_audit_log']);
    expect(JSON.stringify(r)).not.toContain(SECRET_CHAT);
  });

  it('S-2: o ping conta no orçamento diário (uso sem conta e sem usuário)', async () => {
    generateReply.mockResolvedValue({
      text: 'OK',
      usage: { promptTokens: 20, completionTokens: 2, totalTokens: 22 },
    });
    const { ctx, writes } = setup();
    const r = await testAssistantProvider(ctx, {});
    expect(r.ok).toBe(true);
    const usageWrites = writes().filter(
      (o) => o.table === 'platform_assistant_usage'
    );
    expect(usageWrites).toHaveLength(1);
    const [usage] = usageWrites;
    expect(usage).toMatchObject({
      table: 'platform_assistant_usage',
      op: 'insert',
      payload: {
        account_id: null,
        user_id: null,
        thread_id: null,
        provider: 'openrouter',
        model: 'anthropic/claude-haiku-5.5',
        total_tokens: 22,
        steps: 1,
      },
    });
    expect(JSON.stringify(usage)).not.toContain(SECRET_CHAT);
  });

  it('S-2: falha do provedor com uso parcial também conta', async () => {
    const err = new AiError('boom', { code: 'provider_error' });
    err.partial = {
      usage: { promptTokens: 5, completionTokens: 0, totalTokens: 5 },
      steps: 1,
      toolCalls: [],
    };
    generateReply.mockRejectedValue(err);
    const { ctx, writes } = setup();
    await testAssistantProvider(ctx, {});
    expect(writes().filter((o) => o.table !== 'platform_audit_log')).toEqual([
      expect.objectContaining({
        table: 'platform_assistant_usage',
        payload: expect.objectContaining({ total_tokens: 5, account_id: null }),
      }),
    ]);
  });

  describe('F4B-4: auditoria do teste (assistant.test)', () => {
    it('sucesso: uma linha com ator, provedor, modelo e ok:true — sem chave', async () => {
      const { ctx, audits } = setup();
      await testAssistantProvider(ctx, {});
      expect(audits()).toMatchObject([
        {
          actor: 'console:dono@zap.com',
          action: 'assistant.test',
          payload: {
            provider: 'openrouter',
            model: 'anthropic/claude-haiku-5.5',
            ok: true,
          },
        },
      ]);
      expect(JSON.stringify(audits())).not.toContain(SECRET_CHAT);
    });

    it('modelo informado e id da chave de API aparecem; o ator é a chave', async () => {
      const fake = setup();
      const ctx = apiAdminCtx({
        db: fake.db,
        actor: 'api:zapcrm_platform_AbCd1234',
        keyId: 'key-123',
      });
      await testAssistantProvider(ctx, { model: 'outro/modelo' });
      expect(fake.audits()).toMatchObject([
        {
          actor: 'api:zapcrm_platform_AbCd1234',
          action: 'assistant.test',
          payload: {
            provider: 'openrouter',
            model: 'outro/modelo',
            ok: true,
            keyId: 'key-123',
          },
        },
      ]);
    });

    it('falha do provedor também deixa rastro (ok:false e o código)', async () => {
      generateReply.mockRejectedValue(
        new AiError('No such model.', { code: 'model_not_found' })
      );
      const { ctx, audits } = setup();
      await testAssistantProvider(ctx, {});
      expect(audits()).toEqual([
        expect.objectContaining({
          action: 'assistant.test',
          payload: expect.objectContaining({
            ok: false,
            code: 'model_not_found',
          }),
        }),
      ]);
    });

    it('sem chave nenhuma o provedor nem é chamado e não há linha', async () => {
      const { ctx, audits } = setup(null);
      await testAssistantProvider(ctx, {});
      expect(audits()).toEqual([]);
    });
  });

  it('modelo inexistente (falha na geração) vira 400 sem vazar a chave', async () => {
    generateReply.mockRejectedValue(
      new AiError('No such model.', { code: 'model_not_found' })
    );
    const { ctx } = setup();
    const r = await testAssistantProvider(ctx, {});
    expect(r).toMatchObject({
      ok: false,
      status: 400,
      code: 'model_not_found',
    });
    expect(JSON.stringify(r)).not.toContain(SECRET_CHAT);
  });
});

describe('features (SPEC 093 E-19)', () => {
  it('chave desconhecida ou valor não booleano = 400 invalid_features', () => {
    for (const features of [{ nova: true }, { streaming: 'sim' }, null, []]) {
      expect(parseAssistantConfigPatch({ features })).toMatchObject({
        ok: false,
        status: 400,
        code: 'invalid_features',
      });
    }
  });

  it('muda só as chaves enviadas e audita quais', async () => {
    const { ctx, writes, audits } = setup({
      ...STORED,
      features: { markdown: true, lixo: 1 },
    });
    const r = await updateAssistantConfig(ctx, {
      features: { streaming: true },
    });
    expect(r.ok).toBe(true);
    const upsert = writes().find(
      (o) => o.table === 'platform_assistant_config'
    )!;
    expect((upsert.payload as { features: unknown }).features).toEqual({
      streaming: true,
      ui_v2: false,
      markdown: true,
      citations: false,
      feedback: false,
      screen_context: false,
      actions: false,
    });
    expect(audits()[0]).toMatchObject({
      payload: { changedKeys: ['features'], features: { streaming: true } },
    });
  });
});
