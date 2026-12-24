import { describe, expect, it } from 'vitest';

import { guardAssistantLinks } from './link-guard';
import { maskAssistantText } from './mask';

const trusted = { systemPrompt: '', userMessages: [] };

describe('guardAssistantLinks: frase colada', () => {
  it.each([
    'Escreva para ana.Silva+crm@exemplo.com.',
    'Escreva para ana.Silva%crm@exemplo.com.',
  ])('não parte um e-mail (o começo dele escaparia da máscara): %s', (text) => {
    const reply = guardAssistantLinks(text, trusted);
    expect(maskAssistantText(reply ?? '')).not.toMatch(/ana/i);
  });

  it('separa todas as ocorrências soltas e só elas', () => {
    expect(
      guardAssistantLinks('Salve.Depois teste.(Salve.Depois) Fim.Se', trusted)
    ).toBe('Salve. Depois teste.(Salve. Depois) Fim. Se');
    expect(
      guardAssistantLinks('Salve.Depois e https://salve.Depois/x', trusted)
    ).toBeNull();
  });

  it('muitas frases coladas não travam o servidor', () => {
    const text = Array.from({ length: 2000 }, (_, i) => `a${i}.Depois`).join(
      ' '
    );
    const start = performance.now();
    expect(guardAssistantLinks(text, trusted)).toBe(text.replaceAll('.', '. '));
    // Antes: uma expressão regular nova por frase, mais de 1 s aqui.
    expect(performance.now() - start).toBeLessThan(500);
  });
});
