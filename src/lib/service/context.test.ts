import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  apiServiceCtx,
  auditUserIdOf,
  commitWrite,
  sessionServiceCtx,
  toActivityActor,
  unwrapWritten,
} from './context';
import { ServiceError } from './types';

afterEach(() => vi.restoreAllMocks());

function accountsDb(owner: string | null) {
  const eq = vi.fn();
  const chain = {
    select: () => chain,
    eq: (col: string, val: unknown) => {
      eq(col, val);
      return chain;
    },
    maybeSingle: () =>
      Promise.resolve({
        data: owner ? { owner_user_id: owner } : null,
        error: null,
      }),
  };
  const from = vi.fn(() => chain);
  return { db: { from } as unknown as SupabaseClient, from, eq };
}

describe('sessionServiceCtx', () => {
  it('uses the session client and a user actor with the role', () => {
    const db = {} as SupabaseClient;
    const ctx = sessionServiceCtx(
      { supabase: db, accountId: 'acct-1', userId: 'u-1', role: 'admin' },
      { name: 'Ana' }
    );
    expect(ctx).toEqual({
      db,
      accountId: 'acct-1',
      actor: { kind: 'user', userId: 'u-1', role: 'admin', name: 'Ana' },
    });
    expect(ctx.dryRun).toBeUndefined();
  });
});

describe('apiServiceCtx', () => {
  it('builds an api actor with the key name and the account owner as author', async () => {
    const { db, from, eq } = accountsDb('owner-1');
    const ctx = await apiServiceCtx(
      { supabase: db, accountId: 'acct-1', keyId: 'key-1', keyName: 'n8n' },
      { dryRun: true }
    );
    expect(from).toHaveBeenCalledWith('accounts');
    expect(eq).toHaveBeenCalledWith('id', 'acct-1');
    expect(ctx).toEqual({
      db,
      accountId: 'acct-1',
      actor: {
        kind: 'api',
        apiKeyId: 'key-1',
        apiKeyName: 'n8n',
        auditUserId: 'owner-1',
      },
      dryRun: true,
    });
  });

  it('owner not resolvable → ServiceError 500, no internal text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db } = accountsDb(null);
    const err = await apiServiceCtx({
      supabase: db,
      accountId: 'acct-1',
      keyId: 'key-1',
      keyName: 'n8n',
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect(err).toMatchObject({
      code: 'internal',
      status: 500,
      message: 'Internal server error',
    });
  });
});

describe('toActivityActor / auditUserIdOf', () => {
  it('api → { kind: api, keyId, keyName }', () => {
    const actor = {
      kind: 'api' as const,
      apiKeyId: 'key-1',
      apiKeyName: 'n8n',
      auditUserId: 'owner-1',
    };
    expect(toActivityActor(actor)).toEqual({
      kind: 'api',
      keyId: 'key-1',
      keyName: 'n8n',
    });
    expect(auditUserIdOf(actor)).toBe('owner-1');
  });

  it('user → { kind: user, userId, role, name }', () => {
    const actor = {
      kind: 'user' as const,
      userId: 'u-1',
      role: 'agent' as const,
    };
    expect(toActivityActor(actor)).toEqual({
      kind: 'user',
      userId: 'u-1',
      role: 'agent',
      name: null,
    });
    expect(auditUserIdOf(actor)).toBe('u-1');
  });
});

describe('commitWrite / unwrapWritten', () => {
  it('dry run returns what would be written and never calls write', async () => {
    const write = vi.fn();
    const out = await commitWrite({ dryRun: true }, { name: 'A' }, write);
    expect(out).toEqual({ dryRun: true, wouldWrite: { name: 'A' } });
    expect(write).not.toHaveBeenCalled();
    expect(() => unwrapWritten(out)).toThrow(/dry run/);
  });

  it('real run writes and returns the value', async () => {
    const out = await commitWrite({}, { name: 'A' }, async () => ({
      id: 'w-1',
    }));
    expect(out).toEqual({ dryRun: false, value: { id: 'w-1' } });
    expect(unwrapWritten(out)).toEqual({ id: 'w-1' });
  });

  it('a write that throws propagates (no outcome)', async () => {
    await expect(
      commitWrite({ dryRun: false }, {}, async () => {
        throw new ServiceError('conflict', 'x', 409);
      })
    ).rejects.toMatchObject({ code: 'conflict' });
  });
});
