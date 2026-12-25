import { describe, expect, it } from 'vitest';

import {
  citationFromHref,
  citationNumbers,
  linkCitations,
  parseSources,
  splitCitations,
  stripCitations,
} from './sources';

/** O contrato do §5.3. */
const NEW_FORMAT = [
  {
    n: 1,
    title: 'Canais',
    section: 'Conectar por QRCode',
    document_id: '11111111-1111-4111-8111-111111111111',
  },
  { n: 3, title: 'Modelos', section: null, document_id: null },
];
/** O que o servidor devolve hoje. */
const OLD_FORMAT = [{ title: 'Canais' }, { title: 'Modelos' }];

describe('parseSources', () => {
  it('lê o formato novo', () => {
    expect(parseSources(NEW_FORMAT)).toEqual([
      {
        n: 1,
        title: 'Canais',
        section: 'Conectar por QRCode',
        documentId: '11111111-1111-4111-8111-111111111111',
      },
      { n: 3, title: 'Modelos', section: null, documentId: null },
    ]);
  });

  it('lê o formato antigo, sem número', () => {
    expect(parseSources(OLD_FORMAT)).toEqual([
      { n: null, title: 'Canais', section: null, documentId: null },
      { n: null, title: 'Modelos', section: null, documentId: null },
    ]);
  });

  it('descarta o que não tem título e o que não é lista', () => {
    expect(parseSources([null, 'x', { n: 1 }, { title: '  ' }])).toEqual([]);
    expect(parseSources({ title: 'x' })).toEqual([]);
    expect(parseSources(undefined)).toEqual([]);
  });

  it('fonte com número inválido é descartada, como no servidor', () => {
    for (const n of [0, -1, 1.5, '1']) {
      expect(parseSources([{ n, title: 'x' }])).toEqual([]);
    }
  });
});

describe('citationNumbers', () => {
  it('só o formato novo tem números', () => {
    expect([...citationNumbers(parseSources(NEW_FORMAT))]).toEqual([1, 3]);
    expect(citationNumbers(parseSources(OLD_FORMAT)).size).toBe(0);
  });

  it('lista misturada não transforma nada', () => {
    const mixed = parseSources([NEW_FORMAT[0], OLD_FORMAT[0]]);
    expect(citationNumbers(mixed).size).toBe(0);
  });
});

const numbers = new Set([1, 3]);

describe('splitCitations', () => {
  it('separa só os números que têm fonte', () => {
    expect(splitCitations('Abra Canais [1][3]. Veja [2].', numbers)).toEqual([
      { type: 'text', text: 'Abra Canais ' },
      { type: 'cite', n: 1 },
      { type: 'cite', n: 3 },
      { type: 'text', text: '. Veja [2].' },
    ]);
  });

  it('sem números, o texto sai inteiro', () => {
    expect(splitCitations('a [1] b', new Set())).toEqual([
      { type: 'text', text: 'a [1] b' },
    ]);
  });
});

describe('linkCitations', () => {
  it('cria o link do rodapé, inclusive com dois seguidos e antes de ":"', () => {
    expect(linkCitations('Faça assim [1][3]: pronto', numbers)).toBe(
      'Faça assim [\\[1\\]](#assistant-source-1)[\\[3\\]](#assistant-source-3): pronto'
    );
  });

  it('não toca em código, link, imagem, escape nem número sem fonte', () => {
    for (const text of [
      'use `a[1]` aqui',
      '```\nx[1]\n```',
      '```\nbloco aberto [1]',
      '[1](https://exemplo.com)',
      '![1](x.png)',
      '\\[1]',
      'item [2]',
    ]) {
      expect(linkCitations(text, numbers)).toBe(text);
    }
  });

  it('sem números, devolve o mesmo texto', () => {
    expect(linkCitations('a [1]', new Set())).toBe('a [1]');
  });

  it('o href gerado é reconhecido', () => {
    expect(citationFromHref('#assistant-source-3')).toBe(3);
    expect(citationFromHref('#assistant-source-x')).toBeNull();
    expect(citationFromHref('https://exemplo.com')).toBeNull();
    expect(citationFromHref(undefined)).toBeNull();
  });
});

describe('stripCitations', () => {
  it('tira os números com fonte e o espaço antes deles', () => {
    expect(stripCitations('Abra Canais [1][3]. Veja [2].', numbers)).toBe(
      'Abra Canais. Veja [2].'
    );
  });
});
