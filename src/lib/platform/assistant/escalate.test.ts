import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/notifications/emit', () => ({
  emitSystemEvent: vi.fn(() => {
    throw new Error('o teste injeta o emit');
  }),
}));

import {
  ESCALATE_RPC,
  ESCALATION_SUMMARY_MAX,
  buildEscalationSummary,
  escalateThread,
} from './escalate';
import { assistantFakeDb, type Row } from './test-fake-db';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const U1 = '11111111-0000-4000-8000-000000000001';
const OWNER = '99999999-0000-4000-8000-000000000009';
const T1 = 'a1a1a1a1-0000-4000-8000-000000000001';
const ESC = 'eeeeeeee-0000-4000-8000-000000000005';

const REQUESTER = {
  accountId: A,
  userId: U1,
  account: { id: A, name: 'Acme' },
  userName: 'Maria Souza',
  userEmail: 'maria@acme.com',
};

function seed(): Record<string, Row[]> {
  return {
    platform_assistant_messages: [
      {
        id: 'm1',
        thread_id: T1,
        account_id: A,
        role: 'user',
        content: 'Meu nome é Maria Souza, fone 11987654321',
        sources: [],
        created_at: '1',
      },
      {
        id: 'm2',
        thread_id: T1,
        account_id: A,
        role: 'assistant',
        content: 'Não sei.',
        sources: [],
        created_at: '2',
      },
    ],
    accounts: [{ id: A, owner_user_id: OWNER }],
    // `profiles.email` é editável pelo usuário (S-3): nunca é lido.
    profiles: [{ user_id: OWNER, email: 'forjado@outro.com' }],
  };
}

/** E-mail confirmado do login (auth.users), como o service role devolveria. */
const authEmail = vi.fn(async (userId: string) =>
  userId === OWNER ? 'dono@acme.com' : null
);

function rpc(outcome: Record<string, unknown> | null, error: unknown = null) {
  return {
    [ESCALATE_RPC]: () => ({
      data: outcome ? [outcome] : null,
      error: error as { message: string } | null,
    }),
  };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('buildEscalationSummary', () => {
  it('determinístico, mascarado, sem o nome do usuário, ≤ 2.000', () => {
    const summary = buildEscalationSummary({
      messages: [
        {
          role: 'user',
          content: `Meu e-mail é maria@acme.com, sou Maria. ${'x'.repeat(5000)}`,
        },
        { role: 'assistant', content: 'ok' },
      ],
      source: 'user',
      userName: 'Maria Souza',
    });
    expect(summary).toContain('The user asked to talk to support.');
    expect(summary).not.toMatch(/maria@acme|Maria/);
    expect(summary.length).toBeLessThanOrEqual(ESCALATION_SUMMARY_MAX);
  });

  it('a resposta vai sem Markdown nem número de citação; a pergunta, como veio', () => {
    const summary = buildEscalationSummary({
      messages: [
        { role: 'user', content: 'apareceu **erro** [1]' },
        { role: 'assistant', content: 'Abra **Canais** [1][2].' },
      ],
      source: 'user',
    });
    expect(summary).toContain('User: apareceu **erro** [1]');
    expect(summary).toContain('Assistant: Abra Canais.');
  });
});

describe('escalateThread', () => {
  it('escalada nova: RPC com dono da sessão e resumo mascarado; emite uma vez com o e-mail no evento', async () => {
    const fake = assistantFakeDb(seed(), {
      rpc: rpc({ outcome: 'ok', escalation_id: ESC, created: true }),
    });
    const emit = vi.fn();
    const out = await escalateThread(
      fake.db,
      { requester: REQUESTER, threadId: T1, source: 'user', locale: 'pt-BR' },
      { emit, authEmail }
    );
    expect(out).toEqual({ outcome: 'ok', escalationId: ESC, created: true });
    // S-3: o e-mail do titular vem do login do dono, não de profiles.email.
    expect(authEmail).toHaveBeenCalledWith(OWNER);
    expect(JSON.stringify(emit.mock.calls[0][0])).not.toContain('forjado');
    const args = fake.rpcCalls[0].args;
    expect(args).toMatchObject({
      p_account_id: A,
      p_user_id: U1,
      p_thread_id: T1,
      p_source: 'user',
      p_locale: 'pt-BR',
    });
    expect(String(args.p_summary)).not.toMatch(/11987654321|Maria|maria@acme/);
    expect(emit).toHaveBeenCalledTimes(1);
    const event = emit.mock.calls[0][0];
    expect(event).toMatchObject({
      type: 'assistant.escalated',
      accountId: A,
      account: { id: A, name: 'Acme', ownerEmail: 'dono@acme.com' },
      data: {
        escalation: {
          id: ESC,
          source: 'user',
          requesterUserId: U1,
          requesterEmail: 'maria@acme.com',
        },
      },
    });
    // O resumo (conversa) não vai no evento: o e-mail do sistema não leva conversa.
    expect(JSON.stringify(event)).not.toMatch(/Não sei|telefone|summary/);
  });

  it('escalada já aberta: idempotente, nenhum evento novo', async () => {
    const fake = assistantFakeDb(seed(), {
      rpc: rpc({ outcome: 'ok', escalation_id: ESC, created: false }),
    });
    const emit = vi.fn();
    const out = await escalateThread(
      fake.db,
      { requester: REQUESTER, threadId: T1, source: 'user', locale: 'en' },
      { emit }
    );
    expect(out).toEqual({ outcome: 'ok', escalationId: ESC, created: false });
    expect(emit).not.toHaveBeenCalled();
  });

  it('fio alheio = not_found; erro de banco = error; id inválido nem chama', async () => {
    const emit = vi.fn();
    let fake = assistantFakeDb(seed(), {
      rpc: rpc({ outcome: 'thread_not_found' }),
    });
    expect(
      await escalateThread(
        fake.db,
        { requester: REQUESTER, threadId: T1, source: 'user', locale: 'pt-BR' },
        { emit }
      )
    ).toEqual({ outcome: 'not_found' });
    fake = assistantFakeDb(seed(), {
      rpc: rpc(null, { message: 'x', code: '42501' }),
    });
    expect(
      (
        await escalateThread(
          fake.db,
          {
            requester: REQUESTER,
            threadId: T1,
            source: 'user',
            locale: 'pt-BR',
          },
          { emit }
        )
      ).outcome
    ).toBe('error');
    fake = assistantFakeDb(seed());
    expect(
      await escalateThread(
        fake.db,
        {
          requester: REQUESTER,
          threadId: 'x',
          source: 'user',
          locale: 'pt-BR',
        },
        { emit }
      )
    ).toEqual({ outcome: 'not_found' });
    expect(fake.rpcCalls).toHaveLength(0);
    expect(emit).not.toHaveBeenCalled();
  });
});
