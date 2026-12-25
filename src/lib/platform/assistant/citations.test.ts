import { describe, expect, it } from 'vitest';

import {
  MAX_CITED_SOURCES,
  MAX_TITLE_SOURCES,
  createCitationRegistry,
  parseAssistantSources,
  sectionOf,
  stripCitationMarks,
} from './citations';

const DOC_A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const DOC_B = 'bbbbbbbb-0000-4000-8000-00000000000b';

const hit = (
  chunkId: string,
  title: string | null = 'Canais',
  heading: string | null = 'Canais › Conectar',
  documentId = DOC_A
) => ({ chunkId, documentId, title, heading });

function registry(count = 2) {
  const r = createCitationRegistry();
  for (let i = 1; i <= count; i++) r.numberFor(hit(`c${i}`));
  return r;
}

describe('sectionOf', () => {
  it.each([
    ['Canais', 'Canais › Conectar', 'Conectar'],
    ['Canais', 'Canais', null],
    ['Canais', null, null],
    ['Canais', '  ', null],
    [null, 'Só a seção', 'Só a seção'],
    // Título com o próprio separador: sai inteiro, a seção fica inteira.
    ['Guia › Canais', 'Guia › Canais › A › B', 'A › B'],
    // Documento renomeado depois de indexado.
    ['Canais novos', 'Canais › Conectar', 'Conectar'],
    // O indexador corta o prefixo longo: o que sobra é só o título.
    ['Título muito comprido', 'Título muito…', null],
  ])('%s + %s → %s', (title, heading, section) => {
    expect(sectionOf(title, heading)).toBe(section);
  });
});

describe('numeração', () => {
  it('conta de 1 em diante e um trecho repetido mantém o número', () => {
    const r = createCitationRegistry();
    expect(r.numberFor(hit('a'))).toBe(1);
    expect(r.numberFor(hit('b'))).toBe(2);
    expect(r.numberFor(hit('a'))).toBe(1);
    expect(r.numberFor(hit('c'))).toBe(3);
  });

  it('trecho sem título não é citável e não gasta número', () => {
    const r = createCitationRegistry();
    expect(r.numberFor(hit('a', ' '))).toBeNull();
    expect(r.numberFor(hit('b', null))).toBeNull();
    expect(r.numberFor(hit('c'))).toBe(1);
  });

  it('tem teto', () => {
    const r = registry(MAX_CITED_SOURCES);
    expect(r.numberFor(hit('demais'))).toBeNull();
    expect(r.clean(`x [${MAX_CITED_SOURCES + 1}]`)).toBe('x');
  });
});

describe('clean: número inexistente some', () => {
  it.each([
    ['Abra Canais [1].', 'Abra Canais [1].'],
    ['Abra Canais [9].', 'Abra Canais.'],
    ['Abra [9] Canais [2].', 'Abra Canais [2].'],
    ['Abra Canais [1][9][2].', 'Abra Canais [1][2].'],
    ['Abra Canais [1, 9, 2].', 'Abra Canais [1][2].'],
    ['Abra Canais [ 1 ; 1 ].', 'Abra Canais [1].'],
    ['Abra Canais [8, 9].', 'Abra Canais.'],
    ['Abra Canais [0].', 'Abra Canais.'],
    ['[9] Abra Canais.', 'Abra Canais.'],
    ['Um.\n  [9] Dois.', 'Um.\nDois.'],
    ['[9]', ''],
    // Não são marcas.
    ['Veja [1](https://x.example) e [nome].', null],
    ['Veja [telefone], [12a] e [1.5].', null],
    ['Uma [1,\n9] quebrada.', null],
  ])('%j → %j', (raw, expected) => {
    expect(registry().clean(raw)).toBe(expected ?? raw);
  });

  it('o começo limpo é o começo do texto limpo, em qualquer quebra de linha', () => {
    const raw = [
      '[9] Primeiro [1].',
      '',
      '- item [7] do meio [2, 9]',
      '  [8]',
      'Fim [3] [1].',
    ].join('\n');
    const r = registry();
    const whole = r.clean(raw).trim();
    for (let i = raw.indexOf('\n'); i !== -1; i = raw.indexOf('\n', i + 1)) {
      expect(whole.startsWith(r.clean(raw.slice(0, i)).trim())).toBe(true);
    }
  });

  it('texto hostil longo não trava', () => {
    const r = registry();
    const started = performance.now();
    r.clean('['.repeat(50_000));
    r.clean(' '.repeat(50_000));
    r.clean('[1' + ' , 1'.repeat(20_000));
    r.clean(' [9]'.repeat(20_000));
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('citedIn', () => {
  it('só os citados, em ordem de número, com seção e documento', () => {
    const r = createCitationRegistry();
    r.numberFor(hit('a'));
    r.numberFor(hit('b', 'Planos', 'Planos', DOC_B));
    r.numberFor(hit('c', 'Extra', null, 'não é uuid'));
    expect(r.citedIn('Isto [3]. Aquilo [1]. De novo [3].')).toEqual([
      { n: 1, title: 'Canais', section: 'Conectar', document_id: DOC_A },
      { n: 3, title: 'Extra', section: null, document_id: null },
    ]);
  });

  it('sem marca válida: vazio (quem chama cai nos títulos)', () => {
    expect(registry().citedIn('Nada aqui.')).toEqual([]);
    expect(registry().citedIn('Inventado [9].')).toEqual([]);
  });
});

describe('stripCitationMarks', () => {
  it('tira as marcas de outro turno e não mexe no resto', () => {
    expect(stripCitationMarks('Abra [1][2] a tela [telefone] [3].')).toBe(
      'Abra a tela [telefone].'
    );
    expect(stripCitationMarks('Sem marca.')).toBe('Sem marca.');
  });
});

describe('parseAssistantSources', () => {
  it('linha antiga, só com título, continua legível e com teto de 5', () => {
    expect(parseAssistantSources([{ title: ' Canais ' }])).toEqual([
      { title: 'Canais' },
    ]);
    const many = Array.from({ length: 9 }, (_, i) => ({ title: `T${i}` }));
    expect(parseAssistantSources(many)).toHaveLength(MAX_TITLE_SOURCES);
  });

  it('formato novo volta igual, sem o teto dos títulos', () => {
    const cited = Array.from({ length: 8 }, (_, i) => ({
      n: i + 1,
      title: `T${i}`,
      section: i % 2 ? 'S' : null,
      document_id: DOC_A,
    }));
    expect(parseAssistantSources(cited)).toEqual(cited);
  });

  it('descarta o que não reconhece', () => {
    expect(parseAssistantSources(null)).toEqual([]);
    expect(parseAssistantSources({ title: 'x' })).toEqual([]);
    expect(
      parseAssistantSources([
        null,
        'x',
        { title: '' },
        { n: 0, title: 'zero' },
        { n: '1', title: 'texto' },
        { n: 1, title: 'ok', section: 7, document_id: 'x', extra: 'y' },
        { n: 1, title: 'repetido' },
      ])
    ).toEqual([{ n: 1, title: 'ok', section: null, document_id: null }]);
  });
});
