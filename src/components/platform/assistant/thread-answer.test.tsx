// A resposta na aba Conversas usa o renderizador do painel (SPEC 093 §5.5),
// sem runtime do `assistant-ui` por fora.

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';

import ptBR from '../../../../messages/pt-BR.json';
import { ThreadAnswer } from './thread-answer';

const render = (content: string, sources: unknown) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">
      <ThreadAnswer messageId="m1" content={content} sources={sources} />
    </NextIntlClientProvider>
  );

describe('ThreadAnswer', () => {
  it('desenha o Markdown restrito, o marcador e a fonte com a seção', () => {
    const html = render('**Leia** o código. [2]', [
      { n: 2, title: 'Canais', section: 'QRCode', document_id: null },
    ]);
    expect(html).toContain('<strong>Leia</strong>');
    expect(html).toContain('aria-label="Fonte 2"');
    expect(html).toContain('2. Canais › QRCode');
  });

  it('descarta imagem, HTML cru e link que não é http(s)', () => {
    const html = render(
      '![p](https://rastreio.example/p.png) <script>x()</script> [a](mailto:x@y.com)',
      []
    );
    const [drawn, stored] = html.split('<details');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<a ');
    expect(drawn).not.toContain('rastreio.example');
    // O revisor ainda lê o que foi descartado, como texto.
    expect(stored).toContain('rastreio.example');
    expect(stored).toContain('&lt;script&gt;x()&lt;/script&gt;');
    expect(stored).toContain('mailto:x@y.com');
  });

  // SPEC 093 F7, M-1: o endereço que o cliente digitou passa pela trava e pode
  // voltar sob outro texto; quem lê no console precisa ver o destino.
  describe('destino do link', () => {
    const drawn = (content: string, sources: unknown = []) =>
      render(content, sources).split('<details')[0];
    /** O que se lê na tela: `href` e `title` não contam. */
    const visible = (html: string) => html.replace(/<[^>]*>/g, '');
    /** Cada coisa clicável: para onde vai e o que está escrito nela. */
    const clickable = (html: string) =>
      [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(
        (m) => [m[1], visible(m[2])]
      );
    const NESTED = /<a\b(?:(?!<\/a>)[\s\S])*<a\b/;
    const EVIL = 'https://endereco-dele.example/entrar';
    const GOOD = 'https://zapcrm.com.br/';

    it.each([
      ['link em linha', `[painel da sua conta](${EVIL})`],
      ['por referência', `[painel da sua conta][p]\n\n[p]: ${EVIL}`],
      ['referência curta', `[painel]\n\n[painel]: ${EVIL}`],
      ['autolink', `<${EVIL}>`],
      ['texto com cara de outro endereço', `[https://zapcrm.com.br](${EVIL})`],
      ['cara de citação sem fonte', `Veja [1](${EVIL})`],
      ['dentro de negrito e lista', `- **[painel](${EVIL})**`],
      ['em título', `## [painel](${EVIL})`],
      ['sem texto, só imagem', `[![p](https://img.example/p.png)](${EVIL})`],
      ['texto com muitas linhas', `[painel${'\\\n'.repeat(45)}ok](${EVIL})`],
    ])('só o endereço é clicável: %s', (_name, content) => {
      const html = drawn(content);
      expect(clickable(html)).toEqual([[EVIL, EVIL]]);
      expect(visible(html)).toContain(`destino: ${EVIL}`);
    });

    it('autolink dentro do texto do link não vira link dentro de link', () => {
      const html = drawn(`[painel <${GOOD}>](${EVIL})`);
      expect(html).not.toMatch(NESTED);
      expect(clickable(html)).toEqual([
        [GOOD, GOOD],
        [EVIL, EVIL],
      ]);
    });

    it('cada destino fica preso ao seu texto, apesar de direção solta', () => {
      const html = drawn(`\u2067[ajuda](${GOOD}) [painel](${EVIL})`);
      expect(html).toContain('<bdi dir="ltr"><bdi>ajuda</bdi><span');
      expect(html).toContain('<bdi dir="ltr"><bdi>painel</bdi><span');
    });

    it('cara de citação com fonte: mostra o destino', () => {
      const html = drawn(`Veja [\\[1\\]](${EVIL}) e [1]`, [
        { n: 1, title: 'Canais', section: null, document_id: null },
      ]);
      expect(visible(html)).toContain(`destino: ${EVIL}`);
      // O marcador de verdade continua sendo botão, sem destino.
      expect(html).toContain('aria-label="Fonte 1"');
      expect(visible(html).match(/destino:/g)).toHaveLength(1);
    });

    it('não deixa o `title` do link anunciar outro endereço', () => {
      const html = drawn(`[painel](${EVIL} "https://zapcrm.com.br")`);
      expect(html).not.toContain('title=');
      expect(html).not.toContain('zapcrm.com.br');
    });

    it('tira o usuário antes do @, que se passa por domínio', () => {
      const html = drawn(
        '[painel](https://zapcrm.com.br:443@endereco-dele.example/entrar)'
      );
      expect(clickable(html)).toEqual([[EVIL, EVIL]]);
      expect(html).not.toContain('zapcrm.com.br');
    });

    it('mostra o domínio de letras parecidas em punycode', () => {
      // O "а" é cirílico.
      const html = drawn('[painel](https://zаpcrm.example)');
      expect(visible(html)).toContain('destino: https://xn--');
    });

    it('isola a direção do texto do link', () => {
      const html = drawn(`[\u202Eoãçatoc](${EVIL})`);
      expect(html).toContain('<bdi>\u202Eoãçatoc</bdi><span');
    });

    it('endereço que o navegador não lê não vira link', () => {
      const html = drawn('[painel](https://[dele)');
      expect(html).not.toContain('<a ');
      expect(visible(html)).toContain('destino: https://%5Bdele');
    });
  });

  it('formato antigo de fontes: só os títulos', () => {
    const html = render('Oi [1].', [{ title: 'Canais' }]);
    expect(html).toContain('Fontes: Canais');
    expect(html).toContain('Oi [1].');
  });
});
