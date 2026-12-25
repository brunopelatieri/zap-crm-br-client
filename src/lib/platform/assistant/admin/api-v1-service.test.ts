import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 091 F4b: o que a API de plataforma faz de diferente do console
// (só restringe) e a prova de que os serviços do console gravam o ator
// `api:<prefixo>` quando recebem `apiAdminCtx`.

import {
  applyV1ConfigPatch,
  findSecretishField,
  parseV1ConfigPatch,
  parseV1ProviderTest,
  toV1State,
  toV1Thread,
} from './api-v1-service';
import { apiAdminCtx, consoleAdminCtx } from './context';
import { deletePlatformDocument } from './knowledge-service';
import { restorePromptVersion, updatePrompt } from './prompt-service';
import { makeFakeDb, type RecordedOp } from './test-support';

const API_ACTOR = 'api:zapcrm_platform_AbCd1234';
const CIPHER = 'CIPHERTEXT-DA-CHAVE-DO-PROVEDOR';
const VID = '11111111-1111-4111-8111-111111111111';
const DOC = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('parseV1ConfigPatch: a chave do provedor nunca entra', () => {
  it.each([
    'api_key',
    'embeddings_api_key',
    'apiKey',
    'openrouter_api_key',
    'secret',
    'password',
    'access_token',
    'token',
    'authorization_bearer',
  ])('%s → 400 key_not_accepted', (field) => {
    const r = parseV1ConfigPatch({ model: 'x', [field]: 'sk-aaaa' });
    expect(r).toMatchObject({
      ok: false,
      status: 400,
      code: 'key_not_accepted',
    });
    // A mensagem cita o NOME do campo, jamais o valor.
    expect(JSON.stringify(r)).not.toContain('sk-aaaa');
  });

  it('daily_token_budget não é confundido com credencial', () => {
    expect(findSecretishField({ daily_token_budget: 1000 })).toBeNull();
    const r = parseV1ConfigPatch({ daily_token_budget: 1000 });
    expect(r).toEqual({
      ok: true,
      data: { config: { daily_token_budget: 1000 }, prompt: null },
    });
  });

  it('separa prompt de configuração e valida tudo antes', () => {
    const r = parseV1ConfigPatch({
      system_prompt: 'Você é o assistente.',
      prompt_note: 'v2',
      model: 'anthropic/claude-haiku-5.5',
      is_active: true,
    });
    expect(r).toEqual({
      ok: true,
      data: {
        config: { model: 'anthropic/claude-haiku-5.5', is_active: true },
        prompt: { system_prompt: 'Você é o assistente.', note: 'v2' },
      },
    });
  });

  it('erros do console continuam valendo (campo desconhecido, orçamento, nota sem prompt, vazio)', () => {
    expect(parseV1ConfigPatch(null)).toMatchObject({ ok: false, status: 400 });
    expect(parseV1ConfigPatch({ foo: 1 })).toMatchObject({
      ok: false,
      code: 'bad_request',
    });
    expect(parseV1ConfigPatch({ daily_token_budget: -1 })).toMatchObject({
      code: 'invalid_budget',
    });
    expect(parseV1ConfigPatch({ prompt_note: 'x' })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(parseV1ConfigPatch({})).toMatchObject({ ok: false, status: 400 });
    // Um campo inválido barra o corpo todo: nada é gravado pela metade.
    expect(
      parseV1ConfigPatch({ system_prompt: 'ok', daily_token_budget: 'x' })
    ).toMatchObject({ ok: false, status: 400 });
  });
});

describe('parseV1ProviderTest: só o modelo', () => {
  it('sem corpo ou só com model', () => {
    expect(parseV1ProviderTest(undefined)).toEqual({ ok: true, data: {} });
    expect(parseV1ProviderTest({ model: ' m ' })).toEqual({
      ok: true,
      data: { model: 'm' },
    });
  });

  it('chave e provedor são recusados (o provedor mandaria a chave gravada a outro host)', () => {
    expect(parseV1ProviderTest({ api_key: 'sk-x' })).toMatchObject({
      ok: false,
      code: 'key_not_accepted',
    });
    expect(parseV1ProviderTest({ provider: 'openai' })).toMatchObject({
      ok: false,
      status: 400,
    });
    expect(parseV1ProviderTest({ model: '' })).toMatchObject({
      code: 'invalid_model',
    });
  });
});

describe('projeções', () => {
  it('toV1State só carrega os campos listados (um campo novo e sensível não vaza)', () => {
    const state = {
      configured: true,
      active: true,
      hasKey: true,
      hasEmbeddingsKey: false,
      provider: 'openrouter',
      model: 'm',
      embeddingsProvider: 'openai',
      systemPrompt: 'p',
      dailyTokenBudget: 10,
      providerOptions: { denyDataCollection: true },
      features: { streaming: true },
      featureLocks: { streaming: true },
      updatedAt: null,
      defaults: { provider: 'openrouter', model: 'm', dailyTokenBudget: 10 },
      apiKey: 'sk-vazou',
      api_key: CIPHER,
    } as never;
    const out = toV1State(state);
    expect(Object.keys(out).sort()).toEqual(
      [
        'active',
        'configured',
        'dailyTokenBudget',
        'defaults',
        'embeddingsProvider',
        'featureLocks',
        'features',
        'hasEmbeddingsKey',
        'hasKey',
        'model',
        'provider',
        'providerOptions',
        'systemPrompt',
        'updatedAt',
      ].sort()
    );
    expect(JSON.stringify(out)).not.toContain('sk-vazou');
    expect(JSON.stringify(out)).not.toContain(CIPHER);
  });

  it('toV1Thread tira o nome de quem perguntou e mantém o resto', () => {
    const t = toV1Thread({
      id: 't',
      account_id: 'a',
      account_name: 'Loja',
      user_id: 'u',
      user_name: 'Maria da Silva',
      status: 'escalated' as const,
      escalated_at: null,
      last_message_at: null,
      created_at: 'x',
    });
    expect('user_name' in t).toBe(false);
    expect(t).toMatchObject({ user_id: 'u', account_name: 'Loja' });
  });
});

describe('o ator da chave chega à gravação e à auditoria (A-14)', () => {
  it('apiAdminCtx: ator api:<prefixo>, sem usuário', () => {
    const fake = makeFakeDb();
    expect(apiAdminCtx({ db: fake.db, actor: API_ACTOR })).toEqual({
      db: fake.db,
      actor: API_ACTOR,
      userId: null,
      // F4B-2: a lista de hosts da importação por URL vem do servidor.
      urlHostAllowlist: expect.any(Array),
      urlHostAllowlistDiscarded: expect.any(Array),
    });
    expect(
      consoleAdminCtx(fake.db, { email: 'dono@zap.com', userId: 'u1' })
    ).not.toHaveProperty('urlHostAllowlist');
    expect(
      consoleAdminCtx(fake.db, { email: 'dono@zap.com', userId: 'u1' }).actor
    ).toBe('console:dono@zap.com');
  });

  function promptDb(current: string | null) {
    return makeFakeDb((op: RecordedOp) => {
      if (op.table === 'platform_assistant_config' && op.op === 'select') {
        return { data: { system_prompt: current } };
      }
      if (op.table === 'platform_assistant_prompts' && op.op === 'insert') {
        return { data: { id: VID } };
      }
      if (op.table === 'platform_assistant_prompts' && op.op === 'select') {
        return { data: { id: VID, system_prompt: 'texto antigo' } };
      }
      return { data: null };
    });
  }

  it('updatePrompt: versão com source=api, created_by e auditoria do ator', async () => {
    const fake = promptDb('antigo');
    const ctx = apiAdminCtx({ db: fake.db, actor: API_ACTOR });
    const res = await updatePrompt(ctx, { system_prompt: 'novo texto' });
    expect(res).toMatchObject({ ok: true, data: { changed: true } });
    const version = fake.ops.find(
      (o) => o.table === 'platform_assistant_prompts' && o.op === 'insert'
    )!;
    expect(version.payload).toMatchObject({
      source: 'api',
      created_by: API_ACTOR,
    });
    expect(fake.audits()).toEqual([
      expect.objectContaining({
        actor: API_ACTOR,
        action: 'assistant.prompt.update',
      }),
    ]);
  });

  it('restorePromptVersion: auditoria assistant.prompt.restore com o ator', async () => {
    const fake = promptDb('outro');
    const ctx = apiAdminCtx({ db: fake.db, actor: API_ACTOR });
    await restorePromptVersion(ctx, { id: VID });
    expect(fake.audits()[0]).toMatchObject({
      actor: API_ACTOR,
      action: 'assistant.prompt.restore',
    });
  });

  it('deletePlatformDocument: apaga só o documento e audita com o ator', async () => {
    const fake = makeFakeDb((op: RecordedOp) =>
      op.table === 'platform_kb_documents' && op.op === 'delete'
        ? { data: [{ id: DOC, title: 'Guia' }] }
        : { data: null }
    );
    const ctx = apiAdminCtx({ db: fake.db, actor: API_ACTOR });
    const res = await deletePlatformDocument(ctx, { id: DOC });
    expect(res).toEqual({ ok: true, data: { id: DOC, deleted: true } });
    const deletes = fake.ops.filter((o) => o.op === 'delete');
    expect(deletes.map((o) => o.table)).toEqual(['platform_kb_documents']);
    expect(fake.audits()[0]).toMatchObject({
      actor: API_ACTOR,
      action: 'assistant.document.delete',
    });
  });

  it('parseV1ConfigPatch: provider e embeddings_provider só pelo console (a chave gravada seguiria para outro host)', () => {
    for (const field of ['provider', 'embeddings_provider']) {
      const res = parseV1ConfigPatch({ [field]: 'openai', model: 'm' });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('console_only');
    }
  });

  it('parseV1ConfigPatch: `__proto__` do JSON cru não contorna key_not_accepted nem console_only (F4B-1)', () => {
    // Literal `{ __proto__: … }` não reproduz o ataque: só `JSON.parse` cria
    // `__proto__` como propriedade própria.
    const bodies = [
      '{"__proto__":{"api_key":"sk-atacante"},"model":"m"}',
      '{"__proto__":{"provider":"openai","embeddings_api_key":"sk-x"},"model":"m"}',
      '{"__proto__":{"model":"m"}}',
    ];
    for (const raw of bodies) {
      const res = parseV1ConfigPatch(JSON.parse(raw));
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.status).toBe(400);
    }
    // Nada vazou para o protótipo global.
    expect(({} as Record<string, unknown>).api_key).toBeUndefined();
  });

  it('applyV1ConfigPatch: config e prompt auditam com o ator e o estado não traz a chave', async () => {
    const fake = makeFakeDb((op: RecordedOp) => {
      if (op.table === 'platform_assistant_config' && op.op === 'select') {
        return {
          data: {
            provider: 'openrouter',
            model: 'anthropic/claude-haiku-5.5',
            api_key: CIPHER,
            embeddings_provider: 'openai',
            embeddings_api_key: CIPHER,
            system_prompt: 'antigo',
            is_active: true,
            daily_token_budget: 5000,
            provider_options: {},
            updated_at: null,
          },
        };
      }
      if (op.table === 'platform_assistant_prompts' && op.op === 'insert') {
        return { data: { id: VID } };
      }
      return { data: null };
    });
    const ctx = apiAdminCtx({ db: fake.db, actor: API_ACTOR });
    const parsed = parseV1ConfigPatch({
      daily_token_budget: 9000,
      system_prompt: 'novo prompt',
    });
    if (!parsed.ok) throw new Error('parse');
    const res = await applyV1ConfigPatch(ctx, parsed.data);
    expect(res.ok).toBe(true);
    expect(fake.audits().map((a) => [a.actor, a.action])).toEqual([
      [API_ACTOR, 'assistant.config.update'],
      [API_ACTOR, 'assistant.prompt.update'],
    ]);
    const upserts = fake.ops.filter(
      (o) => o.table === 'platform_assistant_config' && o.op === 'upsert'
    );
    expect(upserts[0].payload).toMatchObject({ updated_by: API_ACTOR });
    // O estado devolvido diz que há chave, mas nunca a chave (nem cifrada).
    expect(JSON.stringify(res)).not.toContain(CIPHER);
    expect(res.ok && res.data.state.hasKey).toBe(true);
    expect(res.ok && res.data.prompt).toEqual({
      changed: true,
      version_id: VID,
    });
  });
});

it('PATCH aceita `features` como configuração (escopo config)', () => {
  expect(parseV1ConfigPatch({ features: { streaming: true } })).toEqual({
    ok: true,
    data: { config: { features: { streaming: true } }, prompt: null },
  });
});
