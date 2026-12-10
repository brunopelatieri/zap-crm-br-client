import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const h = vi.hoisted(() => ({
  loadAiConfig: vi.fn(),
  loadPlatform: vi.fn(),
}));

vi.mock('./config', () => ({ loadAiConfig: h.loadAiConfig }));
vi.mock('@/lib/platform/assistant/config', async (orig) => ({
  ...(await orig<typeof import('@/lib/platform/assistant/config')>()),
  loadPlatformAssistantConfig: h.loadPlatform,
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: () => ({}) }));

import {
  PLATFORM_SCOPE,
  accountScope,
  knowledgeStoreFor,
  resolveScopeConfig,
} from './scope';

const db = {} as SupabaseClient;

beforeEach(() => {
  h.loadAiConfig.mockReset();
  h.loadPlatform.mockReset();
});

describe('knowledgeStoreFor', () => {
  it('cada escopo recebe a store dele', () => {
    expect(knowledgeStoreFor(db, accountScope('acct-a')).scope).toEqual({
      kind: 'account',
      accountId: 'acct-a',
    });
    expect(knowledgeStoreFor(db, PLATFORM_SCOPE).scope).toEqual({
      kind: 'platform',
    });
  });

  it('o escopo de plataforma não carrega conta e é imutável', () => {
    expect(PLATFORM_SCOPE).not.toHaveProperty('accountId');
    expect(Object.isFrozen(PLATFORM_SCOPE)).toBe(true);
  });
});

describe('resolveScopeConfig', () => {
  it('conta: delega a loadAiConfig com a conta e as opções', async () => {
    const cfg = { provider: 'openai' };
    h.loadAiConfig.mockResolvedValue(cfg);
    await expect(
      resolveScopeConfig(db, accountScope('acct-a'), { requireActive: false })
    ).resolves.toBe(cfg);
    expect(h.loadAiConfig).toHaveBeenCalledWith(db, 'acct-a', {
      requireActive: false,
    });
    expect(h.loadPlatform).not.toHaveBeenCalled();
  });

  it('plataforma: nunca lê a config de conta e converte para o motor', async () => {
    h.loadPlatform.mockResolvedValue({
      provider: 'openrouter',
      model: 'm',
      apiKey: 'k',
      systemPrompt: null,
      isActive: true,
      embeddingsTarget: null,
      providerOptions: {},
      dailyTokenBudget: 10,
    });
    const out = await resolveScopeConfig(db, PLATFORM_SCOPE);
    expect(h.loadAiConfig).not.toHaveBeenCalled();
    expect(out).toMatchObject({
      provider: 'openrouter',
      autoReplyEnabled: false,
      handoffAgentId: null,
    });
  });

  it('plataforma indisponível = null', async () => {
    h.loadPlatform.mockResolvedValue(null);
    expect(await resolveScopeConfig(db, PLATFORM_SCOPE)).toBeNull();
  });
});
