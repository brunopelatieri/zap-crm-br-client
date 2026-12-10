import { describe, expect, it } from 'vitest';

import { verifiedEmailOf } from './verified-email';

describe('verifiedEmailOf (SPEC 091 S-3)', () => {
  it('só devolve o e-mail confirmado', () => {
    expect(
      verifiedEmailOf({ email: ' a@b.com ', email_confirmed_at: '2026-01-01' })
    ).toBe('a@b.com');
    expect(
      verifiedEmailOf({ email: 'a@b.com', email_confirmed_at: null })
    ).toBe(null);
    expect(verifiedEmailOf({ email: 'a@b.com' })).toBeNull();
    expect(verifiedEmailOf({ email: '', email_confirmed_at: 'x' })).toBeNull();
    expect(
      verifiedEmailOf({ email: null, email_confirmed_at: 'x' })
    ).toBeNull();
  });
});
