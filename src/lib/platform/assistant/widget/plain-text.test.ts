import { describe, expect, it } from 'vitest';

import { markdownToPlainText } from './plain-text';

describe('markdownToPlainText', () => {
  it('tira negrito, itálico, crases, título e citação', () => {
    expect(
      markdownToPlainText(
        '## Passos\n\n**Abra** *Configurações* e _salve_ em `Canais`.\n> nota'
      )
    ).toBe('Passos\n\nAbra Configurações e salve em Canais.\nnota');
  });

  it('mantém as listas legíveis', () => {
    expect(markdownToPlainText('1. um\n2. **dois**\n* três')).toBe(
      '1. um\n2. dois\n- três'
    );
  });

  it('link vira texto com o endereço; imagem some', () => {
    expect(
      markdownToPlainText(
        'Veja [o guia](https://exemplo.com/a) ![x](https://exemplo.com/p.png)'
      )
    ).toBe('Veja o guia (https://exemplo.com/a)');
    expect(
      markdownToPlainText('[a@b.com](mailto:a@b.com) <https://exemplo.com>')
    ).toBe('a@b.com https://exemplo.com');
  });

  it('HTML cru some, como na tela; em código, fica', () => {
    expect(
      markdownToPlainText(
        'Veja:\n\n- um\n- <img src="https://rastreio.example/p.png">\n- ![x](https://a.example/p.png)\n\n<!-- nota -->a <b>b</b> `<br>`'
      )
    ).toBe('Veja:\n\n- um\n\na b <br>');
  });

  it('não mexe no que está em código nem em nomes com sublinhado', () => {
    expect(markdownToPlainText('use `**x** _y_` e nome_de_variavel')).toBe(
      'use **x** _y_ e nome_de_variavel'
    );
    expect(markdownToPlainText('```js\na * b * c\n```')).toBe('a * b * c');
  });

  it('asterisco solto e escape continuam como texto', () => {
    expect(markdownToPlainText('2 * 3 = 6 e \\*literal\\*')).toBe(
      '2 * 3 = 6 e *literal*'
    );
  });
});
