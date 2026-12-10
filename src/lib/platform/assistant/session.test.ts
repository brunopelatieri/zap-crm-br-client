import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('não deve tocar o admin');
  },
}));

import {
  AccountBlockedError,
  ForbiddenError,
  UnauthorizedError,
  type AccountContext,
} from '@/lib/auth/account';
import type { AccountRole } from '@/lib/auth/roles';

import {
  AssistantNotFoundError,
  resolveAssistantContext,
  resolveAssistantInPlan,
  resolveAssistantSession,
} from './session';
import { assistantFakeDb } from './test-fake-db';

function account(
  role: AccountRole,
  verifiedEmail: string | null = 'maria@acme.com'
): () => Promise<AccountContext> {
  const { db } = assistantFakeDb({
    profiles: [
      // `profiles.email` é editável pelo próprio usuário (S-3): o
      // assistente nunca o usa.
      { user_id: 'u1', full_name: 'Maria Souza', email: 'forjado@outro.com' },
    ],
  });
  return async () => ({
    supabase: db,
    userId: 'u1',
    accountId: 'acct-a',
    role,
    account: { id: 'acct-a', name: 'Acme' },
    verifiedEmail,
  });
}

const on = async () => true;
const off = async () => false;

describe('S-3: e-mail do solicitante', () => {
  it('vem do login confirmado, nunca de profiles.email', async () => {
    const ctx = await resolveAssistantSession({ getAccount: account('admin') });
    expect(ctx.userEmail).toBe('maria@acme.com');
    expect(ctx.userEmail).not.toBe('forjado@outro.com');
  });

  it('login sem e-mail confirmado = null (o suporte vê só o user_id)', async () => {
    const ctx = await resolveAssistantSession({
      getAccount: account('admin', null),
    });
    expect(ctx.userEmail).toBeNull();
  });

  it('contexto montado sem o campo = null, sem cair no perfil', async () => {
    const base = await account('admin')();
    const { verifiedEmail: _v, ...rest } = base;
    void _v;
    const ctx = await resolveAssistantSession({ getAccount: async () => rest });
    expect(ctx.userEmail).toBeNull();
  });
});

describe('resolveAssistantContext (A-4, A-18)', () => {
  it.each(['owner', 'admin'] as const)(
    '%s com o assistente ligado entra',
    async (role) => {
      const ctx = await resolveAssistantContext({
        getAccount: account(role),
        isAvailable: on,
      });
      expect(ctx).toMatchObject({
        accountId: 'acct-a',
        userId: 'u1',
        role,
        userName: 'Maria Souza',
        userEmail: 'maria@acme.com',
      });
    }
  );

  it.each(['agent', 'viewer'] as const)('%s = 404 uniforme', async (role) => {
    await expect(
      resolveAssistantContext({ getAccount: account(role), isAvailable: on })
    ).rejects.toBeInstanceOf(AssistantNotFoundError);
  });

  it('assistente desligado = 404 uniforme', async () => {
    await expect(
      resolveAssistantContext({
        getAccount: account('owner'),
        isAvailable: off,
      })
    ).rejects.toBeInstanceOf(AssistantNotFoundError);
  });

  it('conta ou usuário bloqueado e perfil sem conta = 404 uniforme', async () => {
    for (const err of [
      new AccountBlockedError('account_blocked'),
      new AccountBlockedError('user_blocked', 'x'),
      new ForbiddenError('Profile is not linked to an account'),
    ]) {
      await expect(
        resolveAssistantContext({
          getAccount: async () => {
            throw err;
          },
          isAvailable: on,
        })
      ).rejects.toBeInstanceOf(AssistantNotFoundError);
    }
  });

  it('sem sessão = 401 (UnauthorizedError segue)', async () => {
    await expect(
      resolveAssistantContext({
        getAccount: async () => {
          throw new UnauthorizedError();
        },
        isAvailable: on,
      })
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('o gate mínimo do DELETE não olha papel nem se está ligado', async () => {
    const ctx = await resolveAssistantSession({
      getAccount: account('viewer'),
    });
    expect(ctx.role).toBe('viewer');
  });
});

describe('resolveAssistantInPlan (fios e escalada)', () => {
  const snap = (enabled: boolean | undefined, override?: boolean) =>
    (async () => ({
      plan: {
        features:
          enabled === undefined ? {} : { platform_assistant_enabled: enabled },
      },
      accountPlan: {
        limitOverrides:
          override === undefined
            ? {}
            : { platform_assistant_enabled: override },
      },
    })) as never;

  it('plano com o recurso (ou override) entra', async () => {
    await expect(
      resolveAssistantInPlan({
        getAccount: account('admin'),
        isAvailable: on,
        loadPlan: snap(true),
      })
    ).resolves.toMatchObject({ accountId: 'acct-a' });
    await expect(
      resolveAssistantInPlan({
        getAccount: account('admin'),
        isAvailable: on,
        loadPlan: snap(false, true),
      })
    ).resolves.toMatchObject({ accountId: 'acct-a' });
  });

  it('plano sem o recurso, override desligando ou falha ao ler = 404', async () => {
    for (const loadPlan of [
      snap(undefined),
      snap(true, false),
      (async () => {
        throw new Error('db down');
      }) as never,
    ]) {
      await expect(
        resolveAssistantInPlan({
          getAccount: account('admin'),
          isAvailable: on,
          loadPlan,
        })
      ).rejects.toBeInstanceOf(AssistantNotFoundError);
    }
  });

  it('lê o plano com o cliente da sessão', async () => {
    const loadPlan = vi.fn(snap(true));
    const ctx = await resolveAssistantInPlan({
      getAccount: account('owner'),
      isAvailable: on,
      loadPlan,
    });
    expect(loadPlan).toHaveBeenCalledWith('acct-a', ctx.supabase);
  });
});
