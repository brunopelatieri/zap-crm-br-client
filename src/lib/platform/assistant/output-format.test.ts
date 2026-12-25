import { describe, expect, it } from 'vitest';

import { parseAssistantFeatures } from './features';
import {
  outputRules,
  plainAssistantText,
  resolveOutputFormat,
} from './output-format';

const ALL = parseAssistantFeatures({
  streaming: true,
  ui_v2: true,
  markdown: true,
  citations: true,
});
const NONE = { markdown: false, citations: false };

describe('resolveOutputFormat', () => {
  it('widget atual (sem stream): nada, mesmo com todas as chaves ligadas', () => {
    expect(resolveOutputFormat(ALL, false)).toEqual(NONE);
  });

  it('sem `ui_v2`: nada, mesmo pedindo stream', () => {
    expect(resolveOutputFormat({ ...ALL, ui_v2: false }, true)).toEqual(NONE);
  });

  it('painel novo: cada chave vale por si, com ou sem `streaming`', () => {
    const on = { markdown: true, citations: true };
    expect(resolveOutputFormat(ALL, true)).toEqual(on);
    expect(resolveOutputFormat({ ...ALL, streaming: false }, true)).toEqual(on);
    expect(resolveOutputFormat({ ...ALL, markdown: false }, true)).toEqual({
      markdown: false,
      citations: true,
    });
    expect(resolveOutputFormat({ ...ALL, citations: false }, true)).toEqual({
      markdown: true,
      citations: false,
    });
  });
});

describe('outputRules', () => {
  it('texto puro: proíbe Markdown e não fala de números', () => {
    const rules = outputRules(NONE);
    expect(rules).toContain('Plain text');
    expect(rules).not.toContain('**bold**');
    expect(rules).not.toContain('[1]');
  });

  it('Markdown: só o subconjunto do §5.5', () => {
    const rules = outputRules({ markdown: true, citations: false });
    expect(rules).not.toContain('Plain text');
    expect(rules).toContain('**bold**');
    expect(rules).toMatch(/never use headings, tables, images/i);
    expect(rules).not.toContain('[1]');
  });

  it('citações: pede o número', () => {
    expect(outputRules({ markdown: false, citations: true })).toContain('[1]');
  });
});

describe('plainAssistantText', () => {
  it.each([
    [
      'Abra **Canais** e *salve* o `token` [1][2].',
      'Abra Canais e salve o token.',
    ],
    [
      'Veja [o site](https://x.example/a).',
      'Veja o site (https://x.example/a).',
    ],
    ['2 * 3 * 4 e a*b*c', '2 * 3 * 4 e a*b*c'],
    ['Seu [telefone] sumiu', 'Seu [telefone] sumiu'],
  ])('%j → %j', (raw, plain) => {
    expect(plainAssistantText(raw)).toBe(plain);
  });
});
