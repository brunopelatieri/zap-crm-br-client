import { describe, expect, it } from 'vitest';

import en from '../../../../messages/en.json';
import ptBR from '../../../../messages/pt-BR.json';

import {
  ASSISTANT_FEATURES,
  IMPLEMENTED_ASSISTANT_FEATURES,
  parseAssistantFeatures,
  parseAssistantFeaturesPatch,
} from './features';

const OFF = Object.fromEntries(ASSISTANT_FEATURES.map((k) => [k, false]));

describe('IMPLEMENTED_ASSISTANT_FEATURES (as que o console mostra)', () => {
  it('hoje só `streaming` tem efeito', () => {
    expect(IMPLEMENTED_ASSISTANT_FEATURES).toEqual(['streaming']);
  });

  it('cada uma tem rótulo e ajuda nos dois dicionários', () => {
    for (const messages of [en, ptBR]) {
      const texts: Record<string, { label?: string; hint?: string }> =
        messages.Platform.assistant.config.features;
      for (const key of IMPLEMENTED_ASSISTANT_FEATURES) {
        expect(texts[key]?.label).toBeTruthy();
        expect(texts[key]?.hint).toBeTruthy();
      }
    }
  });
});

describe('parseAssistantFeatures', () => {
  it('ausente, nulo ou malformado = todas desligadas', () => {
    for (const raw of [undefined, null, {}, [], 'streaming', 1, [true]]) {
      expect(parseAssistantFeatures(raw)).toEqual(OFF);
    }
  });

  it('só `true` liga; chave desconhecida não aparece', () => {
    expect(
      parseAssistantFeatures({
        streaming: true,
        ui_v2: 'true',
        markdown: 1,
        citations: null,
        nova: true,
      })
    ).toEqual({ ...OFF, streaming: true });
  });
});

describe('parseAssistantFeaturesPatch', () => {
  it('devolve só o que veio', () => {
    expect(
      parseAssistantFeaturesPatch({ streaming: true, actions: false })
    ).toEqual({ ok: true, value: { streaming: true, actions: false } });
  });

  it('recusa chave desconhecida, valor não booleano e não objeto', () => {
    const protoKey = JSON.parse('{"__proto__": true}');
    for (const raw of [
      { nova: true },
      { streaming: 'true' },
      { streaming: null },
      protoKey,
      {},
      null,
      [],
      true,
    ]) {
      expect(parseAssistantFeaturesPatch(raw).ok).toBe(false);
    }
  });
});
