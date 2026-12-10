import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('o teste deve injetar o db');
  },
}));

import {
  ASSISTANT_RELEASE_RPC,
  assistantPeriodKey,
  releaseAssistantMessage,
} from './quota';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('assistantPeriodKey', () => {
  it('YYYY-MM em America/Sao_Paulo (o mesmo relógio do contador da 115)', () => {
    expect(assistantPeriodKey(new Date('2026-12-31T23:59:59Z'))).toBe(
      '2026-12'
    );
    // 01/01 00:30 UTC ainda é 31/12 em São Paulo.
    expect(assistantPeriodKey(new Date('2027-01-01T00:30:00Z'))).toBe(
      '2026-12'
    );
    expect(assistantPeriodKey(new Date('2027-01-01T03:30:00Z'))).toBe(
      '2027-01'
    );
  });
});

describe('releaseAssistantMessage', () => {
  it('chama a RPC com a conta e o período do claim', async () => {
    const rpc = vi.fn(async () => ({ data: 4, error: null }));
    const ok = await releaseAssistantMessage(
      { accountId: 'acct-a', periodKey: '2026-12' },
      { db: { rpc } as unknown as Pick<SupabaseClient, 'rpc'> }
    );
    expect(ok).toBe(true);
    expect(rpc).toHaveBeenCalledWith(ASSISTANT_RELEASE_RPC, {
      p_account_id: 'acct-a',
      p_period: '2026-12',
    });
  });

  it('erro ou exceção: false, nunca lança', async () => {
    const failing = vi.fn(async () => ({
      data: null,
      error: { code: '42883' },
    }));
    expect(
      await releaseAssistantMessage(
        { accountId: 'a', periodKey: '2026-12' },
        { db: { rpc: failing } as unknown as Pick<SupabaseClient, 'rpc'> }
      )
    ).toBe(false);
    const throwing = vi.fn(async () => {
      throw new Error('net');
    });
    expect(
      await releaseAssistantMessage(
        { accountId: 'a', periodKey: '2026-12' },
        { db: { rpc: throwing } as unknown as Pick<SupabaseClient, 'rpc'> }
      )
    ).toBe(false);
  });
});
