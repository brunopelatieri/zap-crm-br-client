import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import {
  SYSTEM_NOTIFICATIONS_PURGE_RPC,
  resetSystemNotificationsRetentionThrottle,
  sweepSystemNotificationsRetention,
} from './retention';

function db(result: {
  data?: unknown;
  error?: { code?: string; message: string } | null;
  throws?: boolean;
}) {
  const rpc = vi.fn(async () => {
    if (result.throws) throw new Error('rede');
    return { data: result.data ?? null, error: result.error ?? null };
  });
  return { db: { rpc } as unknown as Pick<SupabaseClient, 'rpc'>, rpc };
}

const NOW = new Date('2026-12-10T12:00:00Z');

beforeEach(() => {
  resetSystemNotificationsRetentionThrottle();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('sweepSystemNotificationsRetention (SPEC 091 S-4)', () => {
  it('chama a purga da 070 com 90 dias e devolve o que apagou', async () => {
    const { db: d, rpc } = db({ data: 7 });
    expect(await sweepSystemNotificationsRetention(d, NOW)).toEqual({
      ran: true,
      deleted: 7,
    });
    expect(rpc).toHaveBeenCalledWith(SYSTEM_NOTIFICATIONS_PURGE_RPC, {
      p_keep_days: 90,
    });
  });

  it('no máximo uma vez por hora por processo (a não ser com force)', async () => {
    const { db: d, rpc } = db({ data: 0 });
    await sweepSystemNotificationsRetention(d, NOW);
    expect(
      (
        await sweepSystemNotificationsRetention(
          d,
          new Date(NOW.getTime() + 30 * 60_000)
        )
      ).ran
    ).toBe(false);
    await sweepSystemNotificationsRetention(
      d,
      new Date(NOW.getTime() + 61 * 60_000)
    );
    await sweepSystemNotificationsRetention(d, NOW, { force: true });
    expect(rpc).toHaveBeenCalledTimes(3);
  });

  it('função ausente (070 não aplicada) não vira erro no log', async () => {
    const { db: d } = db({ error: { code: '42883', message: 'x' } });
    expect(await sweepSystemNotificationsRetention(d, NOW)).toEqual({
      ran: true,
      deleted: 0,
    });
    expect(console.error).not.toHaveBeenCalled();
  });

  it('erro de banco ou exceção: loga e nunca lança', async () => {
    let { db: d } = db({ error: { code: '42501', message: 'denied' } });
    expect((await sweepSystemNotificationsRetention(d, NOW)).deleted).toBe(0);
    expect(console.error).toHaveBeenCalledTimes(1);
    ({ db: d } = db({ throws: true }));
    await expect(
      sweepSystemNotificationsRetention(d, NOW, { force: true })
    ).resolves.toEqual({ ran: true, deleted: 0 });
  });
});
