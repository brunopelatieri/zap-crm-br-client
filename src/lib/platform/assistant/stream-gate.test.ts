import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { HANDOFF_SENTINEL } from '@/lib/ai/defaults';
import { extractLinks } from '@/lib/ai/output-guard';
import {
  STREAM_MODELS,
  loadStream,
} from '@/lib/ai/providers/openrouter-stream-fixtures';

import { ASSISTANT_STREAM_MIN_FIRST_CHARS } from './limits';
import { guardAssistantLinks } from './link-guard';
import { maskAssistantText } from './mask';
import { stripActionMarkers } from './screen/actions';
import { assistantFinalizer, createStreamGate } from './stream-gate';

const SITE = 'https://zapcrm.example/ajuda';
const TRUSTED = { systemPrompt: `Site: ${SITE}`, userMessages: ['oi'] };

function run(
  fragments: string[],
  opts: { trusted?: typeof TRUSTED; userName?: string; min?: number } = {}
) {
  const finalize = assistantFinalizer(opts.trusted ?? TRUSTED, {
    userName: opts.userName,
  });
  const log: string[] = [];
  let shown = '';
  const gate = createStreamGate({
    finalize,
    // Sem segurar o começo, salvo quando o teste é sobre isso.
    minFirstChars: opts.min ?? 0,
    onText: (d) => {
      log.push(d);
      shown += d;
    },
    onReset: () => {
      log.push('<reset>');
      shown = '';
    },
  });
  for (const f of fragments) gate.push(f);
  const beforeEnd = shown;
  const final = finalize(fragments.join(''));
  const { replaced } = gate.finish(final);
  return { log, beforeEnd, shown, final, replaced };
}

/** Cortes de tamanhos variados, sempre os mesmos (falha reproduzível). */
function cut(text: string, seed: number): string[] {
  const out: string[] = [];
  let s = seed;
  for (let i = 0; i < text.length;) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const n = 1 + (s % 17);
    out.push(text.slice(i, i + n));
    i += n;
  }
  return out;
}

describe('liberação por linha', () => {
  it('linha pela metade não sai; sai quando a quebra chega', () => {
    const r = run(['Abra Confi', 'gurações.\nDepois cli', 'que em Canais.']);
    expect(r.log).toEqual([
      'Abra Configurações.',
      '\nDepois clique em Canais.',
    ]);
    expect(r.beforeEnd).toBe('Abra Configurações.');
    expect(r).toMatchObject({ shown: r.final, replaced: false });
  });

  it('dado pessoal cortado entre fragmentos sai mascarado', () => {
    const r = run(['Seu e-mail é mar', 'ia@ac', 'me.com\n', 'Certo, Maria?'], {
      userName: 'Maria Souza',
    });
    expect(r.log.join('')).not.toMatch(/maria|acme/i);
    expect(r).toMatchObject({ shown: r.final, replaced: false });
  });

  it('o que só é dado pessoal em duas linhas: a segunda não sai e o final troca', () => {
    const text = 'O endereço é Rua das Flores,\n123, centro.';
    const whole = maskAssistantText(text, {});
    const r = run(cut(text, 3));
    // A máscara do texto inteiro alcança a primeira linha: já tinha saído.
    expect(whole).not.toContain('Rua das Flores');
    expect(r.shown).not.toContain('123');
    expect(r.final).toBe(whole);
    expect(r.replaced).toBe(true);
  });
});

describe('sinal de encaminhamento', () => {
  it('no início: nada sai', () => {
    const r = run([HANDOFF_SENTINEL, '\nVou passar ao suporte.\n']);
    expect(r).toMatchObject({ log: [], final: null, replaced: false });
  });

  it('partido entre fragmentos, no meio e no fim: nunca aparece; o final troca', () => {
    for (const text of [
      `Primeira linha.\n${HANDOFF_SENTINEL}\nTerceira linha.\n`,
      `Primeira linha.\n${HANDOFF_SENTINEL}`,
    ]) {
      const r = run(cut(text, 7));
      expect(r.shown).toBe('Primeira linha.');
      expect(r).toMatchObject({ final: null, replaced: true });
    }
  });
});

describe('trava de links', () => {
  const bad = 'Veja https://golpe.example/x agora.';
  it.each([
    ['primeira linha', `${bad}\nOutra linha.\n`, ''],
    ['linha do meio', `Uma linha.\n${bad}\nOutra.\n`, 'Uma linha.'],
    ['última linha, sem quebra', `Uma linha.\n${bad}`, 'Uma linha.'],
  ])('link proibido na %s não sai, nem o que vem depois', (_, text, shown) => {
    const r = run(cut(text, 11));
    expect(r.shown).toBe(shown);
    expect(r).toMatchObject({ final: null, replaced: shown !== '' });
  });

  it('link do prompt do proprietário passa', () => {
    const r = run(cut(`Veja ${SITE}.\nPronto.`, 5));
    expect(r.shown).toContain(SITE);
    expect(r).toMatchObject({ shown: r.final, replaced: false });
  });
});

describe('links confiáveis extraídos uma vez', () => {
  it('a decisão é a mesma da trava com o texto confiável inteiro', () => {
    const trusted = {
      systemPrompt: [
        'Veja (https://zapcrm.example/ajuda/), www.loja.example.br/x?a=1#b.',
        'IP 10.0.0.1:8080/painel; ftp://ana@host.example/z e foo_site.example!',
        'Cole/abra docs.example/guia: "app.example", пример.рф e a。example.',
      ].join('\n'),
      userMessages: ['meu site é minhaloja.example, ok?', 'sem link'],
    };
    const finalize = assistantFinalizer(trusted, {});
    const found = [trusted.systemPrompt, ...trusted.userMessages].flatMap((t) =>
      extractLinks(t)
    );
    expect(found.length).toBeGreaterThan(8);
    const replies = [
      ...found,
      ...found.map((l) => `${l}/outro?d=1`),
      'zapcrm.example',
      'outro.example',
      'fim.Depois disso',
      'contatos.csv',
      'a.example',
    ];
    for (const reply of replies) {
      const text = `Abra ${reply} agora`;
      const whole = guardAssistantLinks(text, trusted);
      expect(finalize(text), reply).toBe(
        whole === null ? null : maskAssistantText(whole)
      );
    }
  });
});

describe('marcador de ação', () => {
  it('partido entre fragmentos, não aparece nem deixa o final diferente', () => {
    const r = run(
      cut('Abra a tela.\n[[ACTION:open_screen:/settings]]\nPronto.', 2)
    );
    expect(r.shown).not.toContain('ACTION');
    expect(r).toMatchObject({ shown: r.final, replaced: false });
    expect(stripActionMarkers('a [[ACTION:x:y]] b')).toBe('a  b');
  });
});

describe('começo segurado (SPEC 093 §5.12)', () => {
  const MIN = ASSISTANT_STREAM_MIN_FIRST_CHARS;
  /** Frase sem nada que a máscara ou a trava mexam. */
  const long = 'Abra a tela de canais e confira o estado. '.repeat(5).trim();

  function open(min = MIN) {
    const log: string[] = [];
    const gate = createStreamGate({
      finalize: assistantFinalizer(TRUSTED, {}),
      minFirstChars: min,
      onText: (d) => log.push(d),
      onReset: () => log.push('<reset>'),
    });
    return { gate, log };
  }

  it('resposta curta sai inteira no fim', () => {
    const r = run(['Abra Canais.\n', 'Clique em Testar.'], { min: MIN });
    expect(r.beforeEnd).toBe('');
    expect(r.log).toEqual([r.final]);
    expect(r).toMatchObject({ shown: r.final, replaced: false });
  });

  it('sai de uma vez quando as linhas somam o mínimo, e segue por linha', () => {
    expect(long.length).toBeGreaterThanOrEqual(MIN);
    const { gate, log } = open();
    gate.push('Primeiro passo.\n');
    expect(log).toEqual([]);
    gate.push(`${long}\n`);
    gate.push('Fim.\n');
    expect(log).toEqual([`Primeiro passo.\n${long}`, '\nFim.']);
  });

  it('o mínimo é inclusivo', () => {
    const short = open(5);
    short.gate.push('abcd\n');
    expect(short.log).toEqual([]);
    const exact = open(5);
    exact.gate.push('abcde\n');
    expect(exact.log).toEqual(['abcde']);
  });

  it('frase antes da ferramenta não aparece: sem reset e sem troca', () => {
    const { gate, log } = open();
    gate.push('Vou verificar os guias do produto.\n\n');
    gate.discardStep();
    gate.push(`${long}\n`);
    expect(gate.finish(long)).toEqual({ replaced: false });
    expect(log).toEqual([long]);
  });

  it('frase longa antes da ferramenta ainda é retirada, e o começo volta a ser segurado', () => {
    const { gate, log } = open();
    gate.push(`${long}\n`);
    gate.discardStep();
    gate.push('Curta.\n');
    expect(log).toEqual([long, '<reset>']);
    expect(gate.finish('Curta.')).toEqual({ replaced: true });
    expect(log).toEqual([long, '<reset>', 'Curta.']);
  });

  it.each([
    ['sinal de encaminhamento', HANDOFF_SENTINEL],
    ['link proibido', 'Veja https://golpe.example/x agora.'],
  ])('resposta curta seguida de %s: nada aparece', (_, tail) => {
    const r = run(cut(`Uma linha.\n${tail}`, 7), { min: MIN });
    expect(r.log).toEqual([]);
    expect(r).toMatchObject({ final: null, replaced: false });
  });

  it('o que muda no trecho segurado não conta: nada tinha saído', () => {
    const r = run(cut('O endereço é Rua das Flores,\n123, centro.', 3), {
      min: MIN,
    });
    expect(r.log).toEqual([r.final]);
    expect(r.replaced).toBe(false);
  });
});

describe('passo com ferramenta', () => {
  it('texto liberado antes da ferramenta é descartado com reset; o seguinte vale', () => {
    const log: string[] = [];
    const gate = createStreamGate({
      finalize: assistantFinalizer(TRUSTED, {}),
      minFirstChars: 0,
      onText: (d) => log.push(d),
      onReset: () => log.push('<reset>'),
    });
    gate.push('Vou consultar.\n');
    gate.discardStep();
    gate.push('Resposta.');
    // Conta como troca: a pessoa viu a primeira linha sumir.
    expect(gate.finish('Resposta.')).toEqual({ replaced: true });
    expect(log).toEqual(['Vou consultar.', '<reset>', 'Resposta.']);
  });

  it('sem nada na tela não há reset, e a trava do passo anterior não passa adiante', () => {
    const log: string[] = [];
    const gate = createStreamGate({
      finalize: assistantFinalizer(TRUSTED, {}),
      minFirstChars: 0,
      onText: (d) => log.push(d),
      onReset: () => log.push('<reset>'),
    });
    gate.push('https://golpe.example/x\n');
    gate.discardStep();
    gate.push('Certo.\n');
    expect(log).toEqual(['Certo.']);
    expect(gate.finish('Certo.')).toEqual({ replaced: false });
  });
});

// §8: a junção do que saiu é igual à máscara do texto inteiro. Corpus: as
// respostas reais capturadas na F0 e os documentos da base do assistente (o
// texto que ele parafraseia), com cortes variados.
describe('equivalência com o texto inteiro', () => {
  const answers = STREAM_MODELS.flatMap((model) =>
    readdirSync(resolve(process.cwd(), 'docs/spec-093-f0-fixtures', model))
      .filter((f) => f.endsWith('.sse'))
      .map((f) => {
        const sse = new TextDecoder().decode(
          loadStream(model, f.replace('.sse', '')).bytes
        );
        const text = sse
          .split('\n')
          .filter((l) => l.startsWith('data: {'))
          .map((l) => JSON.parse(l.slice(6)))
          .map((e) => e.choices?.[0]?.delta?.content ?? '')
          .join('');
        return [`${model}/${f}`, text] as const;
      })
  ).filter(([, text]) => text.trim() !== '');

  const baseDir = resolve(process.cwd(), 'docs/assistente-base/base');
  const docs = readdirSync(baseDir)
    .filter((f) => f.endsWith('.md'))
    .map(
      (f) =>
        [
          f,
          // Em seções: o tamanho de uma resposta, não o de um documento.
          readFileSync(resolve(baseDir, f), 'utf8')
            .replace(/\r\n/g, '\n')
            .split(/\n(?=#{2,3} )/),
        ] as const
    );

  it('marcadores de ação de qualquer grafia', () => {
    expectEquivalent(
      [
        'Abra o plano. [[ACTION:navigate:plan]] Depois confira.',
        '[[ action : navigate : plan ]]',
        'Sem fechar [[ACTION:navigate:plan',
        'Segue [[ACTION:x]]] e [1][2] e [[nota]].',
        '[[ACTION:navigate:plan]]',
      ].join('\n')
    );
  });

  it('o corpus existe', () => {
    expect(answers.length).toBeGreaterThan(5);
    expect(docs.length).toBeGreaterThan(40);
  });

  it.each([...answers.map(([name, text]) => [name, [text]] as const), ...docs])(
    '%s',
    (_name, texts) => {
      for (const text of texts) expectEquivalent(text);
    }
  );

  function expectEquivalent(text: string) {
    // Os links do próprio texto valem: aqui se mede a máscara, não a trava.
    const trusted = { systemPrompt: text, userMessages: [] as string[] };
    const whole = maskAssistantText(stripActionMarkers(text).trim(), {});
    for (const [seed, min] of [
      [1, 0],
      [42, 0],
      [1, ASSISTANT_STREAM_MIN_FIRST_CHARS],
    ]) {
      const r = run(cut(text, seed), { trusted, min });
      if (text.includes(HANDOFF_SENTINEL)) {
        expect(r.final).toBeNull();
        expect(r.shown).not.toContain('HANDOFF');
        continue;
      }
      expect(r.shown).toBe(whole);
      expect(r.replaced).toBe(false);
    }
  }
});
