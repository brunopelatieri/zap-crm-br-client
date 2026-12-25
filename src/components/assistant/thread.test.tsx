// Desenha o painel de verdade (runtime + primitivas do `assistant-ui` +
// Markdown), sem navegador: os dois formatos de fonte (SPEC 093 §5.3) e o
// que o Markdown restrito não deixa passar (E-8).

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';

import type { AssistantAction } from '@/lib/platform/assistant/screen/actions';
import {
  viewMessages,
  type ChatMessage,
} from '@/lib/platform/assistant/widget/chat-state';
import { parseSources } from '@/lib/platform/assistant/widget/sources';

import ptBR from '../../../messages/pt-BR.json';
import type { MessageOptions } from './message';
import { AssistantWidgetRuntime, convertMessage } from './runtime';
import { AssistantThread } from './thread';

const NEW_SOURCES = [
  {
    n: 2,
    title: 'Canais',
    section: 'Conectar por QRCode',
    document_id: null,
  },
];
const OLD_SOURCES = [{ title: 'Canais' }, { title: 'Modelos' }];

const noop = () => {};

function render(
  content: string,
  sources: unknown,
  options: MessageOptions = {
    markdown: true,
    citations: true,
    feedback: false,
    actions: false,
  },
  extra: Partial<ChatMessage> = {}
): string {
  const answer: ChatMessage = {
    id: 'm1',
    role: 'assistant',
    content,
    sources: parseSources(sources),
    ...extra,
  };
  const messages = viewMessages({
    messages: [answer],
    turn: null,
    failure: null,
  });
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="UTC">
      <AssistantWidgetRuntime
        messages={messages}
        isRunning={false}
        isSendDisabled={false}
        onSend={noop}
        onStop={noop}
        onVote={options.feedback ? noop : undefined}
        runtimeRef={{ current: null }}
      >
        <AssistantThread
          options={options}
          handlers={{
            onRetry: noop,
            onReload: noop,
            onReveal: noop,
            onVote: noop,
            onVoteDetails: async () => 'saved' as const,
            onAction: noop,
          }}
          isEmpty={false}
          loading={false}
          announcement=""
        />
      </AssistantWidgetRuntime>
    </NextIntlClientProvider>
  );
}

describe('painel novo: fontes e citações', () => {
  it('formato novo: marcador no texto e lista "n. Guia › Seção"', () => {
    const html = render('Leia o código. [2]', NEW_SOURCES);
    expect(html).toContain('aria-label="Fonte 2"');
    expect(html).toContain('2. Canais › Conectar por QRCode');
  });

  it('formato antigo: só os títulos, e o texto não muda', () => {
    const html = render('Passo [1].', OLD_SOURCES);
    expect(html).toContain('Fontes: Canais · Modelos');
    expect(html).toContain('Passo [1].');
    expect(html).not.toContain('aria-label="Fonte 1"');
  });

  it('sem a chave `citations`, nada é transformado', () => {
    const html = render('Leia. [2]', NEW_SOURCES, {
      markdown: true,
      citations: false,
      feedback: false,
      actions: false,
    });
    expect(html).toContain('Leia. [2]');
    expect(html).not.toContain('aria-label="Fonte 2"');
    expect(html).toContain('Fontes: Canais');
  });

  it('com `citations` e sem `markdown`, o marcador também aparece', () => {
    const html = render('**Leia.** [2]', NEW_SOURCES, {
      markdown: false,
      citations: true,
      feedback: false,
      actions: false,
    });
    expect(html).toContain('**Leia.**');
    expect(html).toContain('aria-label="Fonte 2"');
  });
});

describe('painel novo: Markdown restrito', () => {
  it('desenha negrito, itálico, lista, código e link em nova aba', () => {
    const html = render(
      '**a** *b* `c`\n\n1. um\n2. dois\n\n[guia](https://exemplo.com)',
      []
    );
    expect(html).toContain('<strong>a</strong>');
    expect(html).toContain('<em>b</em>');
    expect(html).toMatch(/<code[^>]*>c<\/code>/);
    expect(html).toContain('<ol');
    expect(html).toMatch(
      /<a href="https:\/\/exemplo\.com" target="_blank" rel="noopener noreferrer"/
    );
  });

  it('descarta imagem, HTML cru, tabela e título', () => {
    const html = render(
      [
        '# Título',
        '![pixel](https://rastreio.example/p.png)',
        '<img src="https://rastreio.example/q.png"><script>x()</script>',
        '| a | b |\n| - | - |\n| 1 | 2 |',
        '[clique](javascript:alert(1))',
      ].join('\n\n'),
      []
    );
    expect(html).not.toContain('<img');
    expect(html).not.toContain('rastreio.example');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<table');
    expect(html).not.toContain('<h1');
    expect(html).toContain('Título');
    expect(html).not.toContain('javascript:');
  });

  it('só `http(s)` absoluto vira link; o resto é texto', () => {
    const html = render(
      '[a](mailto:x@y.com) [b](tel:+5511) [c](/settings) [d](//evil.example)',
      []
    );
    expect(html).not.toContain('<a ');
    expect(html).toContain('a b c d');
  });

  it('não mostra o atributo `node` do react-markdown', () => {
    expect(render('- **a**', [])).not.toContain('node=');
  });

  it('sem a chave `markdown`, texto puro', () => {
    const html = render('**a** [x](https://exemplo.com)', [], {
      markdown: false,
      citations: false,
      feedback: false,
      actions: false,
    });
    expect(html).toContain('**a** [x](https://exemplo.com)');
    expect(html).not.toContain('<a ');
  });
});

describe('painel novo: voto', () => {
  const ID = '0b0f8a4e-5a0e-4d52-9a55-2f4f9f0c9a11';
  const on: MessageOptions = {
    markdown: true,
    citations: true,
    feedback: true,
    actions: false,
  };
  const pressed = (html: string, label: string) =>
    new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`)
      .exec(html)?.[0]
      .match(/aria-pressed="(\w+)"/)?.[1];

  it('sem a chave `feedback`, não há botões', () => {
    const html = render('Oi.', [], undefined, { id: ID });
    expect(html).not.toContain('Resposta útil');
    expect(html).not.toContain('Resposta não ajudou');
  });

  it('com a chave, os dois botões nascem soltos', () => {
    const html = render('Oi.', [], on, { id: ID });
    expect(pressed(html, 'Resposta útil')).toBe('false');
    expect(pressed(html, 'Resposta não ajudou')).toBe('false');
  });

  it('o voto gravado volta marcado, sem abrir o motivo', () => {
    const html = render('Oi.', [], on, {
      id: ID,
      feedback: { rating: 'down', reason: 'wrong', comment: 'x' },
    });
    expect(pressed(html, 'Resposta útil')).toBe('false');
    expect(pressed(html, 'Resposta não ajudou')).toBe('true');
    expect(html).not.toContain('<form');
  });

  it('o voto vai ao pacote em `metadata.submittedFeedback`', () => {
    const view = viewMessages({
      messages: [
        {
          id: ID,
          role: 'assistant',
          content: 'Oi.',
          sources: [],
          feedback: { rating: 'down', reason: null, comment: 'velho' },
        },
      ],
      turn: null,
      failure: null,
    })[0];
    expect(convertMessage(view).metadata?.submittedFeedback).toEqual({
      type: 'negative',
      comment: 'velho',
    });
  });
});

describe('painel novo: botões de ação', () => {
  const ID = '0b0f8a4e-5a0e-4d52-9a55-2f4f9f0c9a11';
  const on: MessageOptions = {
    markdown: true,
    citations: true,
    feedback: false,
    actions: true,
  };
  const plan: AssistantAction = {
    id: 'act_1',
    name: 'navigate',
    args: { to: 'plan' },
  };
  const broadcast = (id: string): AssistantAction => ({
    id,
    name: 'open_record',
    args: { kind: 'broadcast', id: ID },
  });

  it('desenha o botão com o texto traduzido, sem endereço nem id', () => {
    const html = render('Veja.', [], on, {
      actions: [plan, broadcast('act_2')],
    });
    expect(html).toContain('aria-label="Ações sugeridas"');
    expect(html).toContain('Abrir Plano e uso');
    expect(html).toContain('Abrir o disparo');
    expect(html).not.toContain('/plan');
    expect(html).not.toContain(ID);
  });

  it('dois registros do mesmo tipo levam número', () => {
    const html = render('Veja.', [], on, {
      actions: [broadcast('act_1'), broadcast('act_2')],
    });
    expect(html).toContain('Abrir o disparo (1)');
    expect(html).toContain('Abrir o disparo (2)');
  });

  it('sem a chave, sem ação ou com a resposta parada, não há botão', () => {
    const label = 'Ações sugeridas';
    const off = { ...on, actions: false };
    expect(render('Veja.', [], off, { actions: [plan] })).not.toContain(label);
    expect(render('Veja.', [], on)).not.toContain(label);
    expect(
      render('Veja.', [], on, { actions: [plan], held: 'Ve' })
    ).not.toContain(label);
  });
});
