import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  ASSISTANT_PURGE_RPC,
  resetAssistantRetentionThrottle,
  sweepPlatformAssistantRetention,
} from './retention';

function db(result: {
  data?: unknown;
  error?: { code?: string; message: string } | null;
}) {
  const rpc = vi.fn(async () => ({
    data: result.data ?? null,
    error: result.error ?? null,
  }));
  return { db: { rpc } as unknown as Pick<SupabaseClient, 'rpc'>, rpc };
}

const NOW = new Date('2026-12-09T12:00:00Z');

beforeEach(() => {
  resetAssistantRetentionThrottle();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('sweepPlatformAssistantRetention', () => {
  it('chama a purga com 90 dias, 13 meses e 1.000 linhas', async () => {
    const { db: d, rpc } = db({
      data: [{ threads: 2, escalations: 1, usage: 5 }],
    });
    const out = await sweepPlatformAssistantRetention(d, NOW);
    expect(rpc).toHaveBeenCalledWith(ASSISTANT_PURGE_RPC, {
      p_content_days: 90,
      p_usage_months: 13,
      p_limit: 1000,
    });
    expect(out).toEqual({ ran: true, threads: 2, escalations: 1, usage: 5 });
  });

  it('no máximo uma vez por hora por processo (a não ser com force)', async () => {
    const { db: d, rpc } = db({
      data: [{ threads: 0, escalations: 0, usage: 0 }],
    });
    await sweepPlatformAssistantRetention(d, NOW);
    expect(
      (
        await sweepPlatformAssistantRetention(
          d,
          new Date(NOW.getTime() + 30 * 60_000)
        )
      ).ran
    ).toBe(false);
    await sweepPlatformAssistantRetention(
      d,
      new Date(NOW.getTime() + 61 * 60_000)
    );
    await sweepPlatformAssistantRetention(d, NOW, { force: true });
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it('117 não aplicada: silencioso; outro erro: loga; nunca lança', async () => {
    const err = vi.spyOn(console, 'error');
    const missing = db({ error: { code: 'PGRST202', message: 'no fn' } });
    expect((await sweepPlatformAssistantRetention(missing.db, NOW)).ran).toBe(
      true
    );
    expect(err).not.toHaveBeenCalled();
    const broken = db({ error: { code: '42501', message: 'denied' } });
    await sweepPlatformAssistantRetention(broken.db, NOW, { force: true });
    expect(err).toHaveBeenCalled();
    const throwing = {
      rpc: vi.fn(async () => {
        throw new Error('net');
      }),
    } as unknown as Pick<SupabaseClient, 'rpc'>;
    await expect(
      sweepPlatformAssistantRetention(throwing, NOW, { force: true })
    ).resolves.toMatchObject({ ran: true, threads: 0 });
  });
});
