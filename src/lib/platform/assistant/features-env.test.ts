import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  ASSISTANT_FEATURES,
  assistantFeatureEnvName,
  parseAssistantFeatures,
} from './features';
import {
  applyAssistantFeatureLocks,
  readAssistantFeatureLocks,
} from './features-env';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('assistantFeatureEnvName', () => {
  it('monta o nome da variável a partir da chave', () => {
    expect(assistantFeatureEnvName('streaming')).toBe(
      'PLATFORM_ASSISTANT_FEATURE_STREAMING'
    );
    expect(assistantFeatureEnvName('screen_context')).toBe(
      'PLATFORM_ASSISTANT_FEATURE_SCREEN_CONTEXT'
    );
  });

  it('dá um nome diferente para cada chave', () => {
    const names = ASSISTANT_FEATURES.map(assistantFeatureEnvName);
    expect(new Set(names).size).toBe(ASSISTANT_FEATURES.length);
  });
});

describe('readAssistantFeatureLocks', () => {
  it('sem variável nenhuma, não trava nada', () => {
    expect(readAssistantFeatureLocks({})).toEqual({});
  });

  it('aceita on, true e 1 para ligar, sem diferenciar caixa nem espaço', () => {
    expect(
      readAssistantFeatureLocks({
        PLATFORM_ASSISTANT_FEATURE_STREAMING: 'on',
        PLATFORM_ASSISTANT_FEATURE_UI_V2: ' TRUE ',
        PLATFORM_ASSISTANT_FEATURE_MARKDOWN: '1',
      })
    ).toEqual({ streaming: true, ui_v2: true, markdown: true });
  });

  it('aceita off, false e 0 para desligar', () => {
    expect(
      readAssistantFeatureLocks({
        PLATFORM_ASSISTANT_FEATURE_STREAMING: 'off',
        PLATFORM_ASSISTANT_FEATURE_FEEDBACK: 'False',
        PLATFORM_ASSISTANT_FEATURE_ACTIONS: '0',
      })
    ).toEqual({ streaming: false, feedback: false, actions: false });
  });

  it('variável vazia vale como ausente', () => {
    expect(
      readAssistantFeatureLocks({
        PLATFORM_ASSISTANT_FEATURE_STREAMING: '',
        PLATFORM_ASSISTANT_FEATURE_UI_V2: '   ',
      })
    ).toEqual({});
  });

  it('valor desconhecido é ignorado e avisa uma vez só por variável', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = { PLATFORM_ASSISTANT_FEATURE_CITATIONS: 'ligado' };
    expect(readAssistantFeatureLocks(env)).toEqual({});
    expect(readAssistantFeatureLocks(env)).toEqual({});
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain(
      'PLATFORM_ASSISTANT_FEATURE_CITATIONS'
    );
    expect(String(warn.mock.calls[0][0])).not.toContain('ligado');
  });

  it('ignora variável que não é de chave conhecida', () => {
    expect(
      readAssistantFeatureLocks({
        PLATFORM_ASSISTANT_FEATURE_TELEPATHY: 'on',
        PLATFORM_ASSISTANT_FEATURES: 'streaming',
      })
    ).toEqual({});
  });
});

describe('applyAssistantFeatureLocks', () => {
  const stored = parseAssistantFeatures({ streaming: false, ui_v2: true });

  it('sem trava, devolve o que está no banco', () => {
    expect(applyAssistantFeatureLocks(stored, {})).toEqual(stored);
  });

  it('a variável liga o que o banco tem desligado', () => {
    expect(
      applyAssistantFeatureLocks(stored, { streaming: true }).streaming
    ).toBe(true);
  });

  it('a variável desliga o que o banco tem ligado', () => {
    expect(applyAssistantFeatureLocks(stored, { ui_v2: false }).ui_v2).toBe(
      false
    );
  });

  it('não mexe nas chaves sem trava e devolve sempre as sete', () => {
    const out = applyAssistantFeatureLocks(stored, { streaming: true });
    expect(out.ui_v2).toBe(true);
    expect(Object.keys(out).sort()).toEqual([...ASSISTANT_FEATURES].sort());
  });
});
