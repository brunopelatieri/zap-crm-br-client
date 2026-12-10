import { describe, it, expect } from 'vitest';

import { FEATURE_KEYS, QUOTA_KEYS, USAGE_QUOTA_KEYS } from '@/lib/plans/types';

import {
  ASSISTANT_FEATURE_KEY,
  ASSISTANT_QUOTA_KEY,
  assistantMessagesMetricKey,
  assistantMonthlyLimit,
  catalogQuotaLimit,
  hideAssistantFromCatalog,
  planIncludesAssistant,
} from './plan';

describe('chaves de plano do assistente (SPEC 091 A-5)', () => {
  it('estão registradas nas listas do plano', () => {
    expect(FEATURE_KEYS).toContain(ASSISTANT_FEATURE_KEY);
    expect(QUOTA_KEYS).toContain(ASSISTANT_QUOTA_KEY);
    expect(USAGE_QUOTA_KEYS).toContain(ASSISTANT_QUOTA_KEY);
  });

  it('o contador é do mês em America/Sao_Paulo (mesmo literal da 115)', () => {
    // 01/01 02:00 UTC ainda é 31/12 em São Paulo.
    expect(assistantMessagesMetricKey(new Date('2027-01-01T02:00:00Z'))).toBe(
      'assistant_messages:2026-12'
    );
    expect(assistantMessagesMetricKey(new Date('2027-01-01T03:00:00Z'))).toBe(
      'assistant_messages:2027-01'
    );
  });
});

describe('planIncludesAssistant — estrito, como plan_feature_strict()', () => {
  it('ausente = desligado; só true literal liga', () => {
    expect(planIncludesAssistant({ features: {} }, {})).toBe(false);
    expect(
      planIncludesAssistant(
        { features: { platform_assistant_enabled: true } },
        {}
      )
    ).toBe(true);
    expect(
      planIncludesAssistant(
        {
          features: {
            platform_assistant_enabled: 'true' as unknown as boolean,
          },
        },
        {}
      )
    ).toBe(false);
  });

  it('a exceção da conta vence o plano, nos dois sentidos', () => {
    expect(
      planIncludesAssistant(
        { features: { platform_assistant_enabled: true } },
        { platform_assistant_enabled: false }
      )
    ).toBe(false);
    expect(
      planIncludesAssistant(
        { features: {} },
        { platform_assistant_enabled: true }
      )
    ).toBe(true);
  });
});

describe('hideAssistantFromCatalog — A-18 no catálogo', () => {
  const row = {
    code: 'pro',
    features: { platform_assistant_enabled: true, ai_enabled: true },
    limits: { assistant_messages_month: 100, contacts: 5000 },
  };

  it('assistente desligado: tira recurso e quota, mantém o resto', () => {
    const out = hideAssistantFromCatalog(row, false);
    expect(out).toEqual({
      code: 'pro',
      features: { ai_enabled: true },
      limits: { contacts: 5000 },
    });
    // não muta a linha original
    expect(row.features.platform_assistant_enabled).toBe(true);
  });

  it('assistente disponível: linha intacta', () => {
    expect(hideAssistantFromCatalog(row, true)).toBe(row);
  });

  it('tolera features/limits nulos', () => {
    expect(
      hideAssistantFromCatalog({ features: null, limits: null }, false)
    ).toEqual({ features: {}, limits: {} });
  });
});

describe('quota mensal ausente = 0 (falha fechada, F0 ratificada)', () => {
  it('plano com o recurso e sem quota: 0 mensagens', () => {
    expect(assistantMonthlyLimit({})).toBe(0);
    expect(assistantMonthlyLimit({ assistant_messages_month: null })).toBe(0);
    expect(assistantMonthlyLimit({ assistant_messages_month: 2.5 })).toBe(0);
    expect(assistantMonthlyLimit({ assistant_messages_month: 300 })).toBe(300);
  });

  it('a exceção da conta vence o plano', () => {
    expect(assistantMonthlyLimit({ assistant_messages_month: 300 }, 50)).toBe(
      50
    );
    expect(assistantMonthlyLimit({}, 50)).toBe(50);
    expect(assistantMonthlyLimit({ assistant_messages_month: 300 }, null)).toBe(
      0
    );
  });

  it('no catálogo, só a quota do assistente vira 0; as demais seguem null = ilimitado', () => {
    expect(catalogQuotaLimit({}, 'assistant_messages_month')).toBe(0);
    expect(catalogQuotaLimit({}, 'contacts')).toBeNull();
    expect(catalogQuotaLimit({ contacts: 10 }, 'contacts')).toBe(10);
  });
});
