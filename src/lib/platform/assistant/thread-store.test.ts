import { beforeEach, describe, expect, it, vi } from 'vitest';

import { assistantFakeDb, type Row } from './test-fake-db';
import {
  RECORD_TURN_RPC,
  countMessages,
  deleteThread,
  getThread,
  listMessages,
  listThreads,
  loadHistory,
  recordTurn,
  toStoredSources,
} from './thread-store';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const U1 = '11111111-0000-4000-8000-000000000001';
const U2 = '22222222-0000-4000-8000-000000000002';
const T_A_U1 = 'a1a1a1a1-0000-4000-8000-000000000001';
const T_A_U2 = 'a2a2a2a2-0000-4000-8000-000000000002';
const T_B_U1 = 'b1b1b1b1-0000-4000-8000-000000000003';

function seed(): Record<string, Row[]> {
  const thread = (
    id: string,
    account_id: string,
    user_id: string,
    at: string
  ) => ({
    id,
    account_id,
    user_id,
    title: `fio ${id.slice(0, 4)}`,
    status: 'open',
    last_message_at: at,
    created_at: at,
  });
  const msg = (
    thread_id: string,
    account_id: string,
    i: number,
    role = 'user'
  ) => ({
    id: `${thread_id}-m${i}`,
    thread_id,
    account_id,
    role,
    content: `msg ${i} de ${thread_id.slice(0, 4)}`,
    sources: role === 'assistant' ? [{ title: 'Guia', chunkId: 'x' }] : [],
    created_at: `2026-12-09T10:00:0${i}Z`,
  });
  return {
    platform_assistant_threads: [
      thread(T_A_U1, A, U1, '2026-12-09T10:00:00Z'),
      thread(T_A_U2, A, U2, '2026-12-09T11:00:00Z'),
      thread(T_B_U1, B, U1, '2026-12-09T12:00:00Z'),
    ],
    platform_assistant_messages: [
      msg(T_A_U1, A, 1),
      msg(T_A_U1, A, 2, 'assistant'),
      msg(T_A_U1, A, 3, 'tool'),
      msg(T_A_U2, A, 1),
      msg(T_B_U1, B, 1),
    ],
    platform_assistant_escalations: [
      { id: 'esc-1', account_id: A, thread_id: T_A_U1 },
    ],
  };
}

const ownerA1 = { accountId: A, userId: U1 };

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('isolamento por conta E usuário', () => {
  it('lista só os fios do usuário nesta conta', async () => {
    const { db } = assistantFakeDb(seed());
    expect((await listThreads(db, ownerA1)).map((t) => t.id)).toEqual([T_A_U1]);
    expect(
      (await listThreads(db, { accountId: A, userId: U2 })).map((t) => t.id)
    ).toEqual([T_A_U2]);
    expect(
      (await listThreads(db, { accountId: B, userId: U1 })).map((t) => t.id)
    ).toEqual([T_B_U1]);
  });

  it('fio de outro admin da MESMA conta ou de outra conta = null', async () => {
    const { db } = assistantFakeDb(seed());
    expect(await getThread(db, ownerA1, T_A_U1)).toMatchObject({ id: T_A_U1 });
    expect(await getThread(db, ownerA1, T_A_U2)).toBeNull();
    expect(await getThread(db, ownerA1, T_B_U1)).toBeNull();
    expect(await getThread(db, ownerA1, 'não-é-uuid')).toBeNull();
  });

  it('apagar fio alheio não apaga nada', async () => {
    const fake = assistantFakeDb(seed());
    expect(await deleteThread(fake.db, ownerA1, T_A_U2)).toEqual({
      deleted: false,
      escalationKept: false,
    });
    expect(await deleteThread(fake.db, ownerA1, T_B_U1)).toEqual({
      deleted: false,
      escalationKept: false,
    });
    expect(fake.tables.platform_assistant_threads).toHaveLength(3);
  });

  it('apagar o próprio fio avisa que a escalada fica', async () => {
    const fake = assistantFakeDb(seed());
    expect(await deleteThread(fake.db, ownerA1, T_A_U1)).toEqual({
      deleted: true,
      escalationKept: true,
    });
    expect(fake.tables.platform_assistant_threads.map((t) => t.id)).toEqual([
      T_A_U2,
      T_B_U1,
    ]);
  });
});

describe('mensagens', () => {
  it('só user/assistant, em ordem, fontes só com título', async () => {
    const { db } = assistantFakeDb(seed());
    const msgs = await listMessages(db, ownerA1, T_A_U1);
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(msgs[1].sources).toEqual([{ title: 'Guia' }]);
    expect(await countMessages(db, ownerA1, T_A_U1)).toBe(3);
  });

  it('botões reconferidos no catálogo; na pergunta, nenhum', async () => {
    const ok = { id: 'act_1', name: 'navigate', args: { to: 'plan' } };
    const rows = seed();
    for (const m of rows.platform_assistant_messages) {
      m.actions = [ok, { id: 'act_2', name: 'delete_all', args: {} }];
    }
    const msgs = await listMessages(assistantFakeDb(rows).db, ownerA1, T_A_U1);
    expect(msgs.map((m) => m.actions)).toEqual([[], [ok]]);
  });

  // D-1: a RPC grava pergunta e resposta na mesma transação, com o mesmo
  // `created_at`; o `id` é sorteado e aqui favorece a resposta.
  function tiedTurns(): Record<string, Row[]> {
    const msg = (id: string, role: string, content: string, s: number) => ({
      id,
      thread_id: T_A_U1,
      account_id: A,
      role,
      content,
      sources: [],
      created_at: `2026-12-25T10:00:0${s}Z`,
    });
    return {
      platform_assistant_messages: [
        msg('f-p1', 'user', 'pergunta 1', 1),
        msg('0-r1', 'assistant', 'resposta 1', 1),
        msg('0-p2', 'user', 'pergunta 2', 2),
        msg('f-r2', 'assistant', 'resposta 2', 2),
        msg('e-p3', 'user', 'pergunta 3', 3),
        msg('1-r3', 'assistant', 'resposta 3', 3),
      ],
    };
  }

  it('D-1: pergunta antes da resposta com o mesmo created_at', async () => {
    const { db } = assistantFakeDb(tiedTurns());
    const msgs = await listMessages(db, ownerA1, T_A_U1);
    expect(msgs.map((m) => m.content)).toEqual([
      'pergunta 1',
      'resposta 1',
      'pergunta 2',
      'resposta 2',
      'pergunta 3',
      'resposta 3',
    ]);
  });

  it('D-1: o corte do limite cai entre turnos, não no meio de um', async () => {
    const { db } = assistantFakeDb(tiedTurns());
    const msgs = await listMessages(db, ownerA1, T_A_U1, 2);
    expect(msgs.map((m) => m.content)).toEqual(['pergunta 3', 'resposta 3']);
  });

  it('histórico no formato do motor', async () => {
    const { db } = assistantFakeDb(seed());
    expect(await loadHistory(db, ownerA1, T_A_U1)).toEqual([
      { role: 'user', content: expect.any(String) },
      { role: 'assistant', content: expect.any(String) },
    ]);
  });

  it('S-2: o histórico ao modelo pede no máximo 8 mensagens (antes 12)', async () => {
    const limits: unknown[] = [];
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'order']) chain[m] = () => chain;
    chain.limit = (n: number) => {
      limits.push(n);
      return Promise.resolve({ data: [], error: null });
    };
    const db = { from: () => chain } as unknown as Parameters<
      typeof loadHistory
    >[0];
    await loadHistory(db, ownerA1, T_A_U1);
    expect(limits).toEqual([8]);
  });

  it('toStoredSources: só título, até 5', () => {
    expect(
      toStoredSources([
        { title: ' A ', chunkId: 'secreto' },
        { title: '' },
        null,
        ...Array.from({ length: 8 }, (_, i) => ({ title: `T${i}` })),
      ])
    ).toEqual([
      { title: 'A' },
      { title: 'T0' },
      { title: 'T1' },
      { title: 'T2' },
      { title: 'T3' },
    ]);
  });

  it('toStoredSources: a citada volta com número, seção e documento', () => {
    const cited = { n: 2, title: 'A', section: 'S', document_id: T_A_U1 };
    expect(toStoredSources([{ ...cited, chunkId: 'secreto' }])).toEqual([
      cited,
    ]);
  });
});

describe('recordTurn', () => {
  const ARGS = {
    owner: ownerA1,
    threadId: null,
    title: 't',
    userText: 'u',
    assistantText: 'a',
    sources: [],
    toolCalls: [],
    provider: 'openrouter' as const,
    model: 'm',
    usage: {
      promptTokens: 3.7,
      completionTokens: 2,
      totalTokens: 5.7,
      costUsd: 0.01,
    },
    steps: 2,
  };

  it('manda o dono da SESSÃO e os números inteiros à RPC', async () => {
    const fake = assistantFakeDb(
      {},
      {
        rpc: {
          [RECORD_TURN_RPC]: () => ({
            data: [{ outcome: 'ok', thread_id: T_A_U1, message_id: T_A_U2 }],
            error: null,
          }),
        },
      }
    );
    expect(await recordTurn(fake.db, ARGS)).toEqual({
      outcome: 'ok',
      threadId: T_A_U1,
      messageId: T_A_U2,
    });
    expect(fake.rpcCalls[0].args).toMatchObject({
      p_account_id: A,
      p_user_id: U1,
      p_thread_id: null,
      p_prompt_tokens: 3,
      p_total_tokens: 5,
      p_cost_usd: 0.01,
      p_max_messages: 40,
    });
  });

  it('manda `p_actions` só quando há botão', async () => {
    const actions = [
      { id: 'act_1', name: 'navigate' as const, args: { to: 'plan' as const } },
    ];
    const fake = assistantFakeDb(
      {},
      {
        rpc: {
          [RECORD_TURN_RPC]: () => ({
            data: [{ outcome: 'ok', thread_id: T_A_U1, message_id: T_A_U2 }],
            error: null,
          }),
        },
      }
    );
    await recordTurn(fake.db, { ...ARGS, actions });
    await recordTurn(fake.db, { ...ARGS, actions: [] });
    expect(fake.rpcCalls[0].args).toMatchObject({ p_actions: actions });
    expect(fake.rpcCalls[1].args).not.toHaveProperty('p_actions');
  });

  it('thread_not_found / thread_full / erro', async () => {
    for (const [data, error, expected] of [
      [[{ outcome: 'thread_not_found' }], null, 'thread_not_found'],
      [[{ outcome: 'thread_full', thread_id: T_A_U1 }], null, 'thread_full'],
      [null, { message: 'x', code: '42501' }, 'error'],
      [[{ outcome: 'ok' }], null, 'error'],
    ] as const) {
      const fake = assistantFakeDb(
        {},
        { rpc: { [RECORD_TURN_RPC]: () => ({ data, error }) } }
      );
      expect((await recordTurn(fake.db, ARGS)).outcome).toBe(expected);
    }
  });

  it('a telemetria só vai quando existe (RPC antiga continua válida)', async () => {
    const rpc = { [RECORD_TURN_RPC]: () => ({ data: null, error: null }) };
    const without = assistantFakeDb({}, { rpc });
    await recordTurn(without.db, ARGS);
    expect(without.rpcCalls[0].args).not.toHaveProperty('p_telemetry');
    const telemetry = { outcome: 'answered' } as never;
    const withIt = assistantFakeDb({}, { rpc });
    await recordTurn(withIt.db, { ...ARGS, telemetry });
    expect(withIt.rpcCalls[0].args).toMatchObject({ p_telemetry: telemetry });
  });
});
