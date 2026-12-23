import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';

import { loadOptedOutMatcher } from './opted-out-phones';

function db(
  rows: { phone: string | null }[] | null,
  error: { message: string } | null = null
) {
  const q: Record<string, unknown> = {
    select: () => q,
    eq: () => q,
    order: () => q,
    range: async () => ({ data: rows, error }),
  };
  return { from: () => q } as unknown as SupabaseClient;
}

describe('loadOptedOutMatcher', () => {
  it('casa pelo final do número, com ou sem máscara e nono dígito', async () => {
    const isOptedOut = await loadOptedOutMatcher(
      db([{ phone: '553388887777' }, { phone: null }]),
      'acc'
    );

    expect(isOptedOut('+55 33 98888-7777')).toBe(true);
    expect(isOptedOut('5533988887770')).toBe(false);
    expect(isOptedOut('')).toBe(false);
  });

  it('lança quando a leitura falha', async () => {
    await expect(
      loadOptedOutMatcher(db(null, { message: 'boom' }), 'acc')
    ).rejects.toThrow('boom');
  });
});
