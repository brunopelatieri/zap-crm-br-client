import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// SPEC 093 F3 — PUT /api/assistant/messages/{id}/feedback. A rota é a real;
// a sessão e o banco são substituídos. A RPC falsa repete a regra da
// `set_platform_assistant_feedback` (128): só o dono do fio, só resposta do
// assistente. A cascata (voto sai com a conversa) é do banco e está no
// verify-128.
// ---------------------------------------------------------------------------

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const U1 = '11111111-0000-4000-8000-000000000001';
const U2 = '22222222-0000-4000-8000-000000000002';
const T = 'a1a1a1a1-0000-4000-8000-000000000001';
const QUESTION = 'c1c1c1c1-0000-4000-8000-000000000001';
const ANSWER = 'c2c2c2c2-0000-4000-8000-000000000002';

const h = vi.hoisted(() => ({
  mode: 'ok' as 'ok' | 'notfound' | 'unauth',
  accountId: '',
  userId: '',
  admin: null as unknown,
}));

vi.mock('@/lib/platform/assistant/session', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/platform/assistant/session')>();
  const { UnauthorizedError } = await import('@/lib/auth/account');
  return {
    ...actual,
    // Desligado, papel baixo, bloqueado ou plano sem o recurso: 'notfound'.
    resolveAssistantInPlan: vi.fn(async () => {
      if (h.mode === 'unauth') throw new UnauthorizedError();
      if (h.mode === 'notfound') throw new actual.AssistantNotFoundError();
      return {
        supabase: {},
        accountId: h.accountId,
        userId: h.userId,
        role: 'admin',
        account: { id: h.accountId, name: 'Acme' },
        userName: 'Maria Souza',
        userEmail: 'maria@acme.com',
      };
    }),
  };
});
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: () => h.admin }));

import {
  assistantFakeDb,
  type Row,
} from '@/lib/platform/assistant/test-fake-db';
import { __resetRateLimitForTests } from '@/lib/rate-limit';

import { GET as getThread } from '../../../threads/[id]/route';
import { PUT } from './route';

let fake: ReturnType<typeof assistantFakeDb>;
let features: Record<string, boolean>;

function setup() {
  features = { feedback: true };
  const votes: Row[] = [];
  const seed: Record<string, Row[]> = {
    platform_assistant_threads: [
      {
        id: T,
        account_id: A,
        user_id: U1,
        title: 't',
        status: 'open',
        last_message_at: '2026-12-25T10:00:00Z',
        created_at: '2026-12-25T10:00:00Z',
      },
    ],
    platform_assistant_messages: [
      {
        id: QUESTION,
        thread_id: T,
        account_id: A,
        role: 'user',
        content: 'pergunta',
        sources: [],
        created_at: '1',
      },
      {
        id: ANSWER,
        thread_id: T,
        account_id: A,
        role: 'assistant',
        content: 'resposta',
        sources: [],
        created_at: '1',
      },
    ],
    platform_assistant_feedback: votes,
    platform_assistant_config: [
      {
        id: true,
        get features() {
          return features;
        },
      },
    ],
  };
  fake = assistantFakeDb(seed, {
    rpc: {
      set_platform_assistant_feedback: (args) => {
        const message = seed.platform_assistant_messages.find(
          (m) => m.id === args.p_message_id && m.role === 'assistant'
        );
        const thread = seed.platform_assistant_threads.find(
          (t) =>
            t.id === message?.thread_id &&
            t.account_id === args.p_account_id &&
            t.user_id === args.p_user_id
        );
        if (!thread) {
          return { data: [{ outcome: 'message_not_found' }], error: null };
        }
        const kept = fake.tables.platform_assistant_feedback.filter(
          (v) => v.message_id !== args.p_message_id
        );
        if (args.p_rating !== null) {
          kept.push({
            message_id: args.p_message_id,
            thread_id: thread.id,
            account_id: args.p_account_id,
            user_id: args.p_user_id,
            rating: args.p_rating,
            reason: args.p_reason,
            comment: args.p_comment,
          });
        }
        fake.tables.platform_assistant_feedback = kept;
        return {
          data: [{ outcome: 'ok', rating: args.p_rating }],
          error: null,
        };
      },
    },
  });
  h.admin = fake.db;
}

beforeEach(() => {
  h.mode = 'ok';
  h.accountId = A;
  h.userId = U1;
  setup();
  __resetRateLimitForTests();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const put = (id: string, body: unknown) =>
  PUT(
    new Request(`http://test/api/assistant/messages/${id}/feedback`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );

const readAnswer = async () => {
  const res = await getThread(new Request('http://test'), {
    params: Promise.resolve({ id: T }),
  });
  const body = (await res.json()) as {
    messages: { id: string; feedback: unknown }[];
  };
  return body.messages;
};

describe('PUT /api/assistant/messages/{id}/feedback', () => {
  it('o dono grava, troca e retira; o fio devolve a nota', async () => {
    let res = await put(ANSWER, { rating: 'up' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ rating: 'up' });
    expect(await readAnswer()).toEqual([
      expect.objectContaining({ id: QUESTION, feedback: null }),
      expect.objectContaining({
        id: ANSWER,
        feedback: { rating: 'up', reason: null, comment: null },
      }),
    ]);

    res = await put(ANSWER, {
      rating: 'down',
      reason: 'incomplete',
      comment: 'faltou o passo; ligue 11 98888-7777',
    });
    expect(await res.json()).toEqual({ rating: 'down' });
    const answer = (await readAnswer())[1];
    expect(answer.feedback).toEqual({
      rating: 'down',
      reason: 'incomplete',
      comment: expect.not.stringContaining('98888'),
    });

    res = await put(ANSWER, { rating: null });
    expect(await res.json()).toEqual({ rating: null });
    expect((await readAnswer())[1].feedback).toBeNull();
  });

  it('manda à RPC a conta e o usuário da sessão', async () => {
    await put(ANSWER, { rating: 'up', account_id: B, user_id: U2 });
    expect(fake.rpcCalls[0].args).toMatchObject({
      p_account_id: A,
      p_user_id: U1,
      p_message_id: ANSWER,
      p_rating: 1,
      p_reason: null,
      p_comment: null,
    });
  });

  it.each([
    ['não é o dono do fio', () => (h.userId = U2), ANSWER],
    ['conversa de outra conta', () => (h.accountId = B), ANSWER],
    ['mensagem do usuário', () => undefined, QUESTION],
    ['assistente desligado', () => (h.mode = 'notfound'), ANSWER],
    ['chave feedback desligada', () => (features = {}), ANSWER],
    ['id que não é uuid', () => undefined, 'abc'],
  ])('404 uniforme: %s', async (_name, arrange, id) => {
    arrange();
    const res = await put(id, { rating: 'up' });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'Not found' });
    expect(fake.tables.platform_assistant_feedback).toEqual([]);
  });

  it('sem sessão: 401', async () => {
    h.mode = 'unauth';
    expect((await put(ANSWER, { rating: 'up' })).status).toBe(401);
  });

  it.each([
    'não é json',
    {},
    { rating: 'meh' },
    { rating: 'up', reason: 'wrong' },
    { rating: null, comment: 'x' },
    { rating: 'down', reason: 'feio' },
    { rating: 'down', comment: 'x'.repeat(501) },
    { rating: 'down', comment: 5 },
  ])('corpo inválido é 400 e não grava: %j', async (body) => {
    const res = await put(ANSWER, body);
    expect(res.status).toBe(400);
    expect(fake.rpcCalls).toEqual([]);
  });

  it('limite de taxa por usuário: 429', async () => {
    for (let i = 0; i < 30; i++) {
      expect((await put(ANSWER, { rating: 'up' })).status).toBe(200);
    }
    expect((await put(ANSWER, { rating: 'up' })).status).toBe(429);
    h.userId = U2;
    expect((await put(ANSWER, { rating: 'up' })).status).toBe(404);
  });
});
