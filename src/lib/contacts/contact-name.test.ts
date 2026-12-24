import { describe, expect, it } from 'vitest';

import { isBlankContactName } from './contact-name';

const PHONE = '5511999990000';

describe('isBlankContactName', () => {
  it('em branco é vazio', () => {
    for (const name of [null, undefined, '', '   ']) {
      expect(isBlankContactName(name, PHONE)).toBe(true);
    }
  });

  it('o próprio telefone é vazio, com ou sem máscara', () => {
    for (const name of [
      PHONE,
      ` +${PHONE} `,
      '+55 (11) 99999-0000',
      '(11) 99999-0000',
    ]) {
      expect(isBlankContactName(name, PHONE)).toBe(true);
    }
  });

  it('outro número não é vazio', () => {
    expect(isBlankContactName('5511888881111', PHONE)).toBe(false);
    expect(isBlankContactName('1234', PHONE)).toBe(false);
  });

  it('texto com o telefone dentro continua sendo nome', () => {
    expect(isBlankContactName(`Ana ${PHONE}`, PHONE)).toBe(false);
  });

  it('só pontuação não casa com telefone vazio', () => {
    expect(isBlankContactName('-', PHONE)).toBe(false);
    expect(isBlankContactName('-', '')).toBe(false);
    expect(isBlankContactName('Ana', undefined)).toBe(false);
  });
});
