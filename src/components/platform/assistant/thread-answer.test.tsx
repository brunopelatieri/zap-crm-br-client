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

  it('formato antigo de fontes: só os títulos', () => {
    const html = render('Oi [1].', [{ title: 'Canais' }]);
    expect(html).toContain('Fontes: Canais');
    expect(html).toContain('Oi [1].');
  });
});
