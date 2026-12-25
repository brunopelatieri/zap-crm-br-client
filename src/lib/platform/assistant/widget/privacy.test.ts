import { describe, expect, it } from 'vitest';

import { privacyIsUnseen, privacySeenValue } from './privacy';

const OFF = { feedback: false, screen: false };
const VOTE = { feedback: true, screen: false };
const BOTH = { feedback: true, screen: true };

describe('aviso de privacidade do widget', () => {
  it('abre para quem nunca dispensou', () => {
    expect(privacyIsUnseen(null, OFF)).toBe(true);
    expect(privacyIsUnseen(null, BOTH)).toBe(true);
  });

  it('não repete o que já foi lido', () => {
    const seen = privacySeenValue(null, BOTH);

    expect(privacyIsUnseen(seen, BOTH)).toBe(false);
    expect(privacyIsUnseen(seen, VOTE)).toBe(false);
    expect(privacyIsUnseen(seen, OFF)).toBe(false);
  });

  it('reabre quando um recurso com dado novo é ligado', () => {
    const base = privacySeenValue(null, OFF);
    expect(privacyIsUnseen(base, OFF)).toBe(false);
    expect(privacyIsUnseen(base, VOTE)).toBe(true);
    expect(privacyIsUnseen(base, { feedback: false, screen: true })).toBe(true);

    const vote = privacySeenValue(base, VOTE);
    expect(privacyIsUnseen(vote, VOTE)).toBe(false);
    expect(privacyIsUnseen(vote, BOTH)).toBe(true);
  });

  it('não esquece um assunto lido quando o recurso é desligado', () => {
    const afterOff = privacySeenValue(privacySeenValue(null, BOTH), OFF);

    expect(privacyIsUnseen(afterOff, BOTH)).toBe(false);
  });
});
