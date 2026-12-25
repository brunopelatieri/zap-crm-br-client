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

describe('Markdown na tela (SPEC 093 §5.5)', () => {
  const site = {
    systemPrompt: 'Ajuda: https://zapcrm.example/ajuda',
    userMessages: [],
  };

  it.each([
    'Veja **https://zapcrm.example/ajuda**.',
    'Veja [a ajuda](https://zapcrm.example/ajuda).',
    '*[https://zapcrm.example/ajuda](https://zapcrm.example/ajuda)*',
    // Citação colada no link: antes, a resposta inteira era descartada.
    'Veja https://zapcrm.example/ajuda[1].',
    'Veja [a ajuda](https://zapcrm.example/ajuda)[1][12].',
    'Veja "**https://zapcrm.example/ajuda**"[1].',
    '**Fim.** Abra "Contatos" & salve em C:\\temp',
  ])('a marcação em volta não barra o link permitido: %s', (text) => {
    expect(guardAssistantLinks(text, site)).toBe(text);
  });

  it.each([
    '[ajuda](https://evil.example/a)',
    '**https://evil.example/a**',
    '[https://zapcrm.example/ajuda](https://evil.example/a)',
    '![x](https://evil.example/p.png)',
    String.raw`[ajuda](https\://evil\.example/a)`,
    '[ajuda](https&#58;//evil&#46;example/a)',
    '[ajuda](https&colon;//evil&period;example/a)',
    '[ajuda](//evil&#x2e;example/a)',
    '[ajuda](https&colon;//evil&Tab;&period;example/a)',
    // O que vem colado no permitido não é o mesmo link.
    'https://zapcrm.example/ajuda**?e=dado',
    'https://zapcrm.example/ajuda[1]?e=dado',
    'https://zapcrm.example/ajuda[115][097]',
    'https://evil.example/a[1].',
  ])('o proibido continua barrado, também com escape: %s', (text) => {
    expect(guardAssistantLinks(text, site)).toBeNull();
  });

  it('marcação repetida não trava o servidor', () => {
    const start = performance.now();
    guardAssistantLinks('*'.repeat(100_000) + 'x', site);
    guardAssistantLinks('&'.repeat(100_000), site);
    guardAssistantLinks('*.'.repeat(50_000) + 'x', site);
    guardAssistantLinks('x' + '[1]'.repeat(30_000), site);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
