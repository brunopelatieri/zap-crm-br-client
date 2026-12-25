import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('o teste deve injetar o db');
  },
}));
// `enc:<texto>` decifra para <texto>; qualquer outra coisa é "chave trocada".
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (v: string) => {
    if (!v.startsWith('enc:')) throw new Error('bad decrypt');
    return v.slice(4);
  },
}));

import {
  DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET,
  PLATFORM_ASSISTANT_CONFIG_TABLE,
  getPlatformAssistantStatus,
  isPlatformAssistantAvailable,
  loadPlatformAssistantConfig,
  loadPlatformEmbeddingsTarget,
  parseDailyTokenBudget,
  toAgentConfig,
} from './config';

type Row = Record<string, unknown> | null;

function makeDb(row: Row, error: unknown = null) {
  const seen: { table?: string; filters: [string, unknown][] } = {
    filters: [],
  };
  const chain = {
    select: () => chain,
    eq: (k: string, v: unknown) => {
      seen.filters.push([k, v]);
      return chain;
    },
    maybeSingle: () => Promise.resolve({ data: row, error }),
  };
  const db = {
    from: (t: string) => {
      seen.table = t;
      return chain;
    },
  } as unknown as SupabaseClient;
  return { db, seen };
}

const FULL: Row = {
  provider: 'openrouter',
  model: ' anthropic/claude-sonnet-5.5 ',
  api_key: 'enc:sk-platform-SECRET',
  embeddings_provider: 'openai',
  embeddings_api_key: 'enc:sk-embed-SECRET',
  system_prompt: 'Você é o assistente do ZAP CRM BR.',
  is_active: true,
  daily_token_budget: '250000',
  provider_options: {},
  updated_at: '2026-12-09T10:00:00Z',
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('loadPlatformAssistantConfig', () => {
  it('lê a linha única (id = true) e decifra as chaves', async () => {
    const { db, seen } = makeDb(FULL);
    const cfg = await loadPlatformAssistantConfig(db);
    expect(seen.table).toBe(PLATFORM_ASSISTANT_CONFIG_TABLE);
    expect(seen.filters).toEqual([['id', true]]);
    expect(cfg).toMatchObject({
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-5.5',
      apiKey: 'sk-platform-SECRET',
      isActive: true,
      dailyTokenBudget: 250000,
      embeddingsTarget: { provider: 'openai', apiKey: 'sk-embed-SECRET' },
    });
  });

  it.each([
    ['sem linha', null],
    ['sem chave', { ...FULL, api_key: null }],
    ['sem modelo', { ...FULL, model: '  ' }],
    ['provedor inválido', { ...FULL, provider: 'gemini' }],
    ['desligado', { ...FULL, is_active: false }],
  ])('%s: o assistente não existe (null) — A-18', async (_n, row) => {
    const { db } = makeDb(row as Row);
    expect(await loadPlatformAssistantConfig(db)).toBeNull();
  });

  it('desligado ainda carrega com requireActive: false (teste do console)', async () => {
    const { db } = makeDb({ ...FULL, is_active: false });
    const cfg = await loadPlatformAssistantConfig(db, { requireActive: false });
    expect(cfg?.isActive).toBe(false);
  });

  it('chave do chat ilegível lança (não parece "não configurado")', async () => {
    const { db } = makeDb({ ...FULL, api_key: 'garbage' });
    await expect(loadPlatformAssistantConfig(db)).rejects.toThrow();
  });

  it('chave de embeddings ilegível só desliga a busca semântica', async () => {
    const { db } = makeDb({
      ...FULL,
      provider: 'openai',
      embeddings_api_key: 'garbage',
    });
    const cfg = await loadPlatformAssistantConfig(db);
    expect(cfg?.apiKey).toBe('sk-platform-SECRET');
    expect(cfg?.embeddingsTarget).toBeNull();
  });

  it('erro de banco lança', async () => {
    const { db } = makeDb(null, { code: '42P01' });
    await expect(loadPlatformAssistantConfig(db)).rejects.toBeTruthy();
  });
});

describe('getPlatformAssistantStatus — nenhum segredo sai', () => {
  it('devolve indicadores, nunca a chave nem o texto cifrado', async () => {
    const { db } = makeDb(FULL);
    const status = await getPlatformAssistantStatus(db);
    expect(status).toMatchObject({
      configured: true,
      active: true,
      hasKey: true,
      hasEmbeddingsKey: true,
      provider: 'openrouter',
      dailyTokenBudget: 250000,
    });
    const json = JSON.stringify(status);
    expect(json).not.toContain('SECRET');
    expect(json).not.toContain('enc:');
    expect(Object.keys(status)).not.toContain('apiKey');
    expect(Object.keys(status)).not.toContain('api_key');
  });

  it('não decifra nada (chave corrompida não derruba o status)', async () => {
    const { db } = makeDb({ ...FULL, api_key: 'garbage' });
    await expect(getPlatformAssistantStatus(db)).resolves.toMatchObject({
      hasKey: true,
    });
  });

  it('sem linha: não configurado, orçamento padrão', async () => {
    const { db } = makeDb(null);
    expect(await getPlatformAssistantStatus(db)).toMatchObject({
      configured: false,
      active: false,
      hasKey: false,
      provider: null,
      dailyTokenBudget: DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET,
    });
  });
});

describe('isPlatformAssistantAvailable', () => {
  it('ligado e configurado = true; desligado = false', async () => {
    expect(await isPlatformAssistantAvailable(makeDb(FULL).db)).toBe(true);
    expect(
      await isPlatformAssistantAvailable(
        makeDb({ ...FULL, is_active: false }).db
      )
    ).toBe(false);
  });

  it('falha de banco fecha (false), sem lançar', async () => {
    const { db } = makeDb(null, { code: '42P01' });
    expect(await isPlatformAssistantAvailable(db)).toBe(false);
  });
});

describe('loadPlatformEmbeddingsTarget', () => {
  it('vale com o assistente desligado (indexar antes de ligar)', async () => {
    const { db } = makeDb({ ...FULL, is_active: false });
    expect(await loadPlatformEmbeddingsTarget(db)).toEqual({
      target: { provider: 'openai', apiKey: 'sk-embed-SECRET' },
      corrupt: false,
    });
  });

  it('sem chave de embeddings, no OpenRouter, reaproveita a chave do chat (D-3)', async () => {
    const { db } = makeDb({ ...FULL, embeddings_api_key: null });
    expect((await loadPlatformEmbeddingsTarget(db)).target).toEqual({
      provider: 'openrouter',
      apiKey: 'sk-platform-SECRET',
    });
  });

  it('chave ilegível marca corrupt; erro de banco não lança', async () => {
    expect(
      await loadPlatformEmbeddingsTarget(
        makeDb({ ...FULL, embeddings_api_key: 'garbage' }).db
      )
    ).toEqual({ target: null, corrupt: true });
    expect(
      await loadPlatformEmbeddingsTarget(makeDb(null, { code: 'x' }).db)
    ).toEqual({ target: null, corrupt: false });
  });
});

describe('chaves de recurso com a trava da stack (SPEC 093 E-19)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sem variável, vale o banco e nada fica travado', async () => {
    const { db } = makeDb({ ...FULL, features: { streaming: true } });
    const status = await getPlatformAssistantStatus(db);
    expect(status.features.streaming).toBe(true);
    expect(status.features.ui_v2).toBe(false);
    expect(status.featureLocks).toEqual({});
    const cfg = await loadPlatformAssistantConfig(db);
    expect(cfg!.features.streaming).toBe(true);
  });

  it('variável "on" liga o que o banco tem desligado, no status e no turno', async () => {
    vi.stubEnv('PLATFORM_ASSISTANT_FEATURE_STREAMING', 'on');
    const { db } = makeDb({ ...FULL, features: {} });
    const status = await getPlatformAssistantStatus(db);
    expect(status.features.streaming).toBe(true);
    expect(status.featureLocks).toEqual({ streaming: true });
    const cfg = await loadPlatformAssistantConfig(db);
    expect(cfg!.features.streaming).toBe(true);
  });

  it('variável "off" desliga o que o banco tem ligado', async () => {
    vi.stubEnv('PLATFORM_ASSISTANT_FEATURE_STREAMING', 'off');
    const { db } = makeDb({ ...FULL, features: { streaming: true } });
    const status = await getPlatformAssistantStatus(db);
    expect(status.features.streaming).toBe(false);
    expect(status.featureLocks).toEqual({ streaming: false });
    const cfg = await loadPlatformAssistantConfig(db);
    expect(cfg!.features.streaming).toBe(false);
  });

  it('a variável não liga o assistente: sem linha, segue não configurado', async () => {
    vi.stubEnv('PLATFORM_ASSISTANT_FEATURE_STREAMING', 'on');
    const { db } = makeDb(null);
    const status = await getPlatformAssistantStatus(db);
    expect(status.configured).toBe(false);
    expect(status.active).toBe(false);
    expect(await loadPlatformAssistantConfig(db)).toBeNull();
  });
});

describe('toAgentConfig', () => {
  it('sem auto-reply, sem handoff e sem ferramentas da conta', async () => {
    const cfg = await loadPlatformAssistantConfig(makeDb(FULL).db);
    const agent = toAgentConfig(cfg!);
    expect(agent).toMatchObject({
      provider: 'openrouter',
      autoReplyEnabled: false,
      handoffAgentId: null,
    });
    expect(agent.toolsConfig).toBeUndefined();
  });
});

describe('parseDailyTokenBudget', () => {
  it('aceita inteiro positivo (número ou texto do bigint) e cai no padrão no resto', () => {
    expect(parseDailyTokenBudget(5000)).toBe(5000);
    expect(parseDailyTokenBudget('5000')).toBe(5000);
    expect(parseDailyTokenBudget(12.9)).toBe(12);
    for (const bad of [0, -1, null, undefined, 'abc', Infinity]) {
      expect(parseDailyTokenBudget(bad)).toBe(
        DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET
      );
    }
  });
});
