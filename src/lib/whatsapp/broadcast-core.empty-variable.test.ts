import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const { send, deadNumber } = vi.hoisted(() => ({
  send: vi.fn(async () => 'wamid.1'),
  deadNumber: vi.fn(async () => undefined),
}));

vi.mock('@/lib/channels/send', () => ({
  cloudChannelContext: () => ({}),
  sendContentViaChannel: send,
}));
vi.mock('@/lib/channels/send-log', () => ({
  channelSourceFromId: () => 'default',
  logOutboundSend: () => undefined,
}));
vi.mock('@/lib/contacts/whatsapp-status', () => ({
  detectDeadNumberOnFailure: deadNumber,
}));

import { deliverBroadcast, type BroadcastPlan } from './broadcast-core';

function fakeDb() {
  const updates: { table: string; values: Record<string, unknown> }[] = [];
  const db = {
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => {
        updates.push({ table, values });
        return { eq: async () => ({ error: null }) };
      },
    }),
  };
  return { db: db as unknown as SupabaseClient, updates };
}

function plan(params: string[][]): BroadcastPlan {
  return {
    broadcastId: 'b1',
    accountId: 'a1',
    channelId: 'ch1',
    channelSource: 'default',
    templateName: 'promo',
    templateLanguage: 'pt_BR',
    phoneNumberId: 'pn',
    accessToken: 'token',
    templateRow: null,
    planned: params.map((p, i) => ({
      recipientRowId: `r${i}`,
      contactId: `c${i}`,
      phone: '5579999999999',
      params: p,
    })),
    rejected: 0,
  };
}

describe('deliverBroadcast — variável vazia', () => {
  beforeEach(() => {
    send.mockClear();
    deadNumber.mockClear();
  });

  it('não chama a Meta e marca a linha com o motivo', async () => {
    const { db, updates } = fakeDb();
    await deliverBroadcast(db, plan([[''], ['Ana']]));

    expect(send).toHaveBeenCalledTimes(1);
    expect(deadNumber).not.toHaveBeenCalled();
    expect(updates[0]).toMatchObject({
      table: 'broadcast_recipients',
      values: {
        status: 'failed',
        error_message:
          'Not sent: template variable {{1}} is empty for this recipient.',
      },
    });
    expect(updates[1].values).toMatchObject({ status: 'sent' });
    expect(updates[2]).toMatchObject({
      table: 'broadcasts',
      values: { status: 'sent' },
    });
  });

  it('campanha só com variável vazia termina como failed', async () => {
    const { db, updates } = fakeDb();
    await deliverBroadcast(db, plan([['']]));

    expect(send).not.toHaveBeenCalled();
    expect(updates.at(-1)?.values).toMatchObject({ status: 'failed' });
  });
});
