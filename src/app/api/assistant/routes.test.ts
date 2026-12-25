import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// SPEC 091 F3 — as rotas `/api/assistant/**`. As rotas são as reais; a
// sessão, o admin (fake em memória com duas contas e dois usuários), o plano
// e o turno são substituídos (o turno tem o teste dele em
// `src/lib/platform/assistant/turn.test.ts`).
// ---------------------------------------------------------------------------

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const U1 = '11111111-0000-4000-8000-000000000001';
const U2 = '22222222-0000-4000-8000-000000000002';
const T_A_U1 = 'a1a1a1a1-0000-4000-8000-000000000001';
const T_A_U2 = 'a2a2a2a2-0000-4000-8000-000000000002';
const T_B_U1 = 'b1b1b1b1-0000-4000-8000-000000000003';
const ESC = 'eeeeeeee-0000-4000-8000-000000000005';

type Mode = 'ok' | 'notfound' | 'unauth';

const h = vi.hoisted(() => ({
  ctxMode: 'ok' as 'ok' | 'notfound' | 'unauth',
  sessionMode: 'ok' as 'ok' | 'notfound' | 'unauth',
  planIncluded: true,
  accountId: '',
  userId: '',
  admin: null as unknown,
  getAccountPlan: vi.fn(),
  runPlatformTurn: vi.fn(),
  emit: vi.fn(),
}));

vi.mock('@/lib/platform/assistant/session', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/platform/assistant/session')>();
  const { UnauthorizedError } = await import('@/lib/auth/account');
  const make = (mode: Mode) => {
    if (mode === 'unauth') throw new UnauthorizedError();
    if (mode === 'notfound') throw new actual.AssistantNotFoundError();
    return {
      supabase: { session: true },
      accountId: h.accountId,
      userId: h.userId,
      role: 'admin',
      account: { id: h.accountId, name: 'Acme' },
      userName: 'Maria',
      userEmail: 'maria@acme.com',
    };
  };
  return {
    ...actual,
    resolveAssistantContext: vi.fn(async () => make(h.ctxMode)),
    resolveAssistantSession: vi.fn(async () => make(h.sessionMode)),
    // Fios e escalada: + plano com o recurso.
    resolveAssistantInPlan: vi.fn(async () =>
      make(h.ctxMode === 'ok' && !h.planIncluded ? 'notfound' : h.ctxMode)
    ),
  };
});

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: () => h.admin }));
vi.mock('@/lib/plans/account-plan', () => ({
  getAccountPlan: h.getAccountPlan,
}));
vi.mock('@/lib/platform/assistant/turn', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/platform/assistant/turn')>()),
  runPlatformTurn: h.runPlatformTurn,
}));
vi.mock('@/lib/notifications/emit', () => ({ emitSystemEvent: h.emit }));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'pt-BR',
  getTranslations: async () => (key: string) => `t:${key}`,
}));

import { __resetRateLimitForTests } from '@/lib/rate-limit';
import {
  createAssistantStreamParser,
  type AssistantStreamEvent,
} from '@/lib/platform/assistant/stream-protocol';
import {
  assistantFakeDb,
  type Row,
} from '@/lib/platform/assistant/test-fake-db';

import { GET as availability } from './availability/route';
import { POST as escalate } from './escalate/route';
import { POST as messages } from './messages/route';
import { GET as listThreads } from './threads/route';
import { DELETE as deleteThread, GET as getThread } from './threads/[id]/route';

function seed(): Record<string, Row[]> {
  const t = (id: string, account_id: string, user_id: string) => ({
    id,
    account_id,
    user_id,
    title: `fio ${id.slice(0, 4)}`,
    status: 'open',
    last_message_at: '2026-12-09T10:00:00Z',
    created_at: '2026-12-09T10:00:00Z',
  });
  return {
    platform_assistant_threads: [
      t(T_A_U1, A, U1),
      t(T_A_U2, A, U2),
      t(T_B_U1, B, U1),
    ],
    platform_assistant_messages: [
      {
        id: 'm1',
        thread_id: T_A_U1,
        account_id: A,
        role: 'user',
        content: 'pergunta [e-mail]',
        sources: [],
        created_at: '1',
      },
      {
        id: 'm2',
        thread_id: T_A_U2,
        account_id: A,
        role: 'user',
        content: 'do outro admin',
        sources: [],
        created_at: '1',
      },
    ],
    platform_assistant_escalations: [],
    platform_audit_log: [],
    platform_assistant_config: [{ id: true, features: { streaming: true } }],
    accounts: [{ id: A, owner_user_id: U1 }],
    profiles: [{ user_id: U1, email: 'maria@acme.com' }],
  };
}

let fake: ReturnType<typeof assistantFakeDb>;

beforeEach(() => {
  h.ctxMode = 'ok';
  h.sessionMode = 'ok';
  h.planIncluded = true;
  h.accountId = A;
  h.userId = U1;
  fake = assistantFakeDb(seed(), {
    rpc: {
      escalate_platform_assistant_thread: (args) => {
        const ok =
          args.p_thread_id === T_A_U1 &&
          args.p_account_id === A &&
          args.p_user_id === U1;
        return ok
          ? {
              data: [{ outcome: 'ok', escalation_id: ESC, created: true }],
              error: null,
            }
          : { data: [{ outcome: 'thread_not_found' }], error: null };
      },
    },
  });
  h.admin = fake.db;
  h.getAccountPlan.mockReset();
  h.runPlatformTurn.mockReset();
  h.emit.mockReset();
  __resetRateLimitForTests();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const post = (url: string, body: unknown) =>
  new Request(`http://test${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

/** Nenhuma resposta das rotas carrega chave ou configuração. */
async function expectNoSecrets(res: Response) {
  const text = await res.clone().text();
  expect(text).not.toMatch(/api_?key|apiKey|sk-|system_?prompt|embeddings/i);
}

describe('GET /api/assistant/availability', () => {
  const snapshot = (
    features: Record<string, boolean>,
    limits: Record<string, number>,
    used = 0
  ) => ({
    quotasEnforced: false,
    plan: { code: 'pro', features, limits },
    accountPlan: { limitOverrides: {} },
    usage: {
      buckets: [
        { key: 'assistant_messages_month', used, limit: 50, status: 'ok' },
      ],
    },
  });

  it('plano com o recurso: 200 com cota', async () => {
    h.getAccountPlan.mockResolvedValue(
      snapshot(
        { platform_assistant_enabled: true },
        { assistant_messages_month: 50 },
        12
      )
    );
    const res = await availability();
    expect(res.status).toBe(200);
    await expectNoSecrets(res);
    expect(await res.json()).toEqual({
      available: true,
      used: 12,
      limit: 50,
      remaining: 38,
      features: {
        streaming: true,
        ui_v2: false,
        markdown: false,
        citations: false,
        feedback: false,
        screen_context: false,
        actions: false,
      },
    });
  });

  it('plano sem o recurso, assistente desligado/papel baixo/bloqueado, falha: 200 {available:false} sem motivo', async () => {
    h.getAccountPlan.mockResolvedValue(snapshot({}, {}));
    expect(await (await availability()).json()).toEqual({ available: false });
    h.ctxMode = 'notfound';
    const res = await availability();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ available: false });
    h.ctxMode = 'ok';
    h.getAccountPlan.mockRejectedValue(new Error('db down'));
    expect(await (await availability()).json()).toEqual({ available: false });
  });

  it('sem sessão: 401', async () => {
    h.ctxMode = 'unauth';
    expect((await availability()).status).toBe(401);
  });
});

describe('404 uniforme (A-18) nas demais rotas', () => {
  it('assistente indisponível para quem pergunta: 404 igual em todas', async () => {
    h.ctxMode = 'notfound';
    const responses = [
      await messages(post('/api/assistant/messages', { message: 'oi' })),
      await listThreads(),
      await getThread(new Request('http://test'), params(T_A_U1)),
      await escalate(post('/api/assistant/escalate', { thread_id: T_A_U1 })),
    ];
    for (const res of responses) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'Not found' });
    }
    expect(h.runPlatformTurn).not.toHaveBeenCalled();
  });
});

describe('plano sem o recurso (A-18)', () => {
  it('fios e escalada: 404; apagar o próprio fio continua valendo', async () => {
    h.planIncluded = false;
    expect((await listThreads()).status).toBe(404);
    expect(
      (await getThread(new Request('http://t'), params(T_A_U1))).status
    ).toBe(404);
    expect(
      (await escalate(post('/api/assistant/escalate', { thread_id: T_A_U1 })))
        .status
    ).toBe(404);
    expect(
      (
        await deleteThread(
          new Request('http://t', { method: 'DELETE' }),
          params(T_A_U1)
        )
      ).status
    ).toBe(200);
  });
});

describe('POST /api/assistant/messages', () => {
  it('valida o corpo', async () => {
    for (const body of [
      'não é json',
      {},
      { message: '   ' },
      { message: 'x'.repeat(2001) },
      { message: 'oi', thread_id: 'abc' },
    ]) {
      const res = await messages(post('/api/assistant/messages', body));
      expect(res.status).toBe(400);
    }
    expect(h.runPlatformTurn).not.toHaveBeenCalled();
  });

  it('conta, usuário e idioma vêm da sessão, nunca do corpo', async () => {
    h.runPlatformTurn.mockResolvedValue({
      status: 'ok',
      threadId: T_A_U1,
      message: { id: 'm', role: 'assistant', content: 'oi', sources: [] },
      escalated: false,
      quota: { used: 1, limit: 10 },
    });
    const res = await messages(
      post('/api/assistant/messages', {
        message: 'oi\u0000',
        thread_id: T_A_U1,
        account_id: B,
        user_id: U2,
        locale: 'en',
      })
    );
    expect(res.status).toBe(200);
    await expectNoSecrets(res);
    expect(await res.json()).toEqual({
      thread_id: T_A_U1,
      message: { id: 'm', role: 'assistant', content: 'oi', sources: [] },
      escalated: false,
      quota: { used: 1, limit: 10 },
    });
    const [input] = h.runPlatformTurn.mock.calls[0];
    expect(input).toMatchObject({
      threadId: T_A_U1,
      message: 'oi',
      locale: 'pt-BR',
      notCoveredText: 't:notCovered',
      ctx: { accountId: A, userId: U1 },
      screen: undefined,
      acceptsActions: false,
    });
  });

  it('SPEC 093 F5: `screen` segue cru para o turno e nunca vira erro', async () => {
    h.runPlatformTurn.mockResolvedValue({
      status: 'ok',
      threadId: T_A_U1,
      message: {
        id: 'm',
        role: 'assistant',
        content: 'oi',
        sources: [],
        actions: [],
      },
      escalated: false,
      quota: { used: 1, limit: 10 },
    });
    for (const [screen, accepts, expected] of [
      [{ module: 'shell', route: '/plan' }, true, true],
      ['lixo', 'true', false],
      [42, 1, false],
    ]) {
      h.runPlatformTurn.mockClear();
      const res = await messages(
        post('/api/assistant/messages', {
          message: 'oi',
          screen,
          accepts_actions: accepts,
        })
      );
      expect(res.status).toBe(200);
      expect(h.runPlatformTurn.mock.calls[0][0]).toMatchObject({
        screen,
        acceptsActions: expected,
      });
    }
  });

  it.each([
    [{ status: 'not_found' }, 404, undefined],
    [{ status: 'thread_full' }, 409, 'thread_full'],
    [
      { status: 'limited', code: 'quota_exceeded', used: 10, limit: 10 },
      429,
      'quota_exceeded',
    ],
    [
      {
        status: 'limited',
        code: 'account_budget_exhausted',
        used: null,
        limit: null,
      },
      429,
      'account_budget_exhausted',
    ],
    [{ status: 'provider_failed' }, 502, 'provider_failed'],
    [{ status: 'unavailable' }, 503, 'unavailable'],
    [{ status: 'error' }, 500, undefined],
  ])('%o → %i', async (outcome, status, code) => {
    h.runPlatformTurn.mockResolvedValue(outcome);
    const res = await messages(
      post('/api/assistant/messages', { message: 'oi' })
    );
    expect(res.status).toBe(status);
    if (code) expect((await res.json()).code).toBe(code);
  });

  it('rate_limited: 429 com Retry-After', async () => {
    h.runPlatformTurn.mockResolvedValue({
      status: 'limited',
      code: 'rate_limited',
      retryAfterSeconds: 12,
      used: null,
      limit: null,
    });
    const res = await messages(
      post('/api/assistant/messages', { message: 'oi' })
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('12');
  });
});

describe('POST /api/assistant/messages com Accept: text/event-stream (SPEC 093)', () => {
  const OK = {
    status: 'ok',
    threadId: T_A_U1,
    message: {
      id: 'm',
      role: 'assistant',
      content: 'Gravado',
      sources: [],
      actions: [{ id: 'act_1', name: 'navigate', args: { to: 'plan' } }],
    },
    escalated: false,
    quota: { used: 1, limit: 10 },
    replaced: true,
  };
  type Emit = (e: AssistantStreamEvent) => void;
  const ask = (accept = 'text/event-stream') => {
    const req = post('/api/assistant/messages', { message: 'oi' });
    req.headers.set('accept', accept);
    return messages(req);
  };
  const JSON_BODY = {
    thread_id: T_A_U1,
    message: OK.message,
    escalated: false,
    quota: OK.quota,
  };

  it('sem o cabeçalho, o turno não recebe quem ouça e o corpo é o de sempre', async () => {
    h.runPlatformTurn.mockResolvedValue(OK);
    const res = await ask('*/*');
    expect(h.runPlatformTurn.mock.calls[0][0]).not.toHaveProperty('onEvent');
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual(JSON_BODY);
  });

  it('com o cabeçalho e a chave desligada (nenhum `start`): o mesmo JSON', async () => {
    h.runPlatformTurn.mockResolvedValue(OK);
    const res = await ask();
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual(JSON_BODY);
  });

  it('recusa antes do provedor continua em JSON, com o status dela', async () => {
    h.runPlatformTurn.mockResolvedValue({
      status: 'limited',
      code: 'rate_limited',
      retryAfterSeconds: 12,
      used: null,
      limit: null,
    });
    const res = await ask();
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('12');
    expect((await res.json()).code).toBe('rate_limited');
  });

  it('stream: cabeçalhos, eventos em ordem e `done` com o texto gravado', async () => {
    h.runPlatformTurn.mockImplementation(
      async ({ onEvent }: { onEvent: Emit }) => {
        onEvent({ type: 'start', turn_id: 'x' });
        onEvent({ type: 'text', delta: 'Provisório' });
        await new Promise((r) => setTimeout(r, 5));
        return OK;
      }
    );
    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe(
      'text/event-stream; charset=utf-8'
    );
    expect(res.headers.get('cache-control')).toContain('no-transform');
    expect(res.headers.get('x-accel-buffering')).toBe('no');
    const events = createAssistantStreamParser().push(await res.text());
    expect(events).toEqual([
      { type: 'start', turn_id: 'x' },
      { type: 'text', delta: 'Provisório' },
      {
        type: 'done',
        thread_id: T_A_U1,
        message: OK.message,
        escalated: false,
        quota: OK.quota,
        replaced: true,
      },
    ]);
  });

  it.each([
    [{ status: 'provider_failed' }, 'provider_failed'],
    [{ status: 'unavailable' }, 'unavailable'],
    [{ status: 'thread_full' }, 'error'],
    [new Error('SEGREDO'), 'error'],
  ])('depois do `start`, a falha vira evento: %s', async (outcome, code) => {
    h.runPlatformTurn.mockImplementation(
      async ({ onEvent }: { onEvent: Emit }) => {
        onEvent({ type: 'start', turn_id: 'x' });
        if (outcome instanceof Error) throw outcome;
        return outcome;
      }
    );
    const body = await (await ask()).text();
    expect(body).not.toContain('SEGREDO');
    expect(createAssistantStreamParser().push(body).at(-1)).toEqual({
      type: 'error',
      code,
    });
  });

  it('exceção antes do `start` = 500 em JSON', async () => {
    h.runPlatformTurn.mockRejectedValue(new Error('boom'));
    expect((await ask()).status).toBe(500);
  });

  it('cliente que desconecta não cancela o turno nem quebra as escritas', async () => {
    let finish!: () => void;
    let finished = false;
    h.runPlatformTurn.mockImplementation(
      async ({ onEvent }: { onEvent: Emit }) => {
        onEvent({ type: 'start', turn_id: 'x' });
        await new Promise<void>((r) => (finish = r));
        onEvent({ type: 'text', delta: 'tarde demais' });
        finished = true;
        return OK;
      }
    );
    const res = await ask();
    await res.body!.cancel();
    finish();
    await vi.waitFor(() => expect(finished).toBe(true));
    expect(console.error).not.toHaveBeenCalled();
  });
});

describe('GET /api/assistant/threads e /threads/{id}', () => {
  it('lista só os fios do usuário nesta conta', async () => {
    const res = await listThreads();
    expect((await res.json()).threads.map((t: { id: string }) => t.id)).toEqual(
      [T_A_U1]
    );
  });

  it('fio do outro admin da mesma conta e fio de outra conta: 404', async () => {
    expect(
      (await getThread(new Request('http://t'), params(T_A_U2))).status
    ).toBe(404);
    expect(
      (await getThread(new Request('http://t'), params(T_B_U1))).status
    ).toBe(404);
    expect(
      (await getThread(new Request('http://t'), params('não-uuid'))).status
    ).toBe(404);
    const res = await getThread(new Request('http://t'), params(T_A_U1));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.messages.map((m: { content: string }) => m.content)).toEqual([
      'pergunta [e-mail]',
    ]);
  });
});

describe('DELETE /api/assistant/threads/{id}', () => {
  it('gate mínimo: apaga o próprio fio mesmo com o assistente indisponível; audita só ids', async () => {
    h.ctxMode = 'notfound';
    const res = await deleteThread(
      new Request('http://t', { method: 'DELETE' }),
      params(T_A_U1)
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true, escalationKept: false });
    expect(fake.tables.platform_assistant_threads.map((t) => t.id)).toEqual([
      T_A_U2,
      T_B_U1,
    ]);
    expect(fake.tables.platform_audit_log).toEqual([
      expect.objectContaining({
        action: 'assistant.thread_delete',
        account_id: A,
        target_user_id: U1,
        payload: { threadId: T_A_U1, escalationKept: false },
      }),
    ]);
  });

  it('fio alheio: 404 e nada apagado; sem sessão utilizável: 404/401', async () => {
    expect(
      (
        await deleteThread(
          new Request('http://t', { method: 'DELETE' }),
          params(T_A_U2)
        )
      ).status
    ).toBe(404);
    expect(
      (
        await deleteThread(
          new Request('http://t', { method: 'DELETE' }),
          params(T_B_U1)
        )
      ).status
    ).toBe(404);
    expect(fake.tables.platform_assistant_threads).toHaveLength(3);
    h.sessionMode = 'notfound';
    expect(
      (
        await deleteThread(
          new Request('http://t', { method: 'DELETE' }),
          params(T_A_U1)
        )
      ).status
    ).toBe(404);
    h.sessionMode = 'unauth';
    expect(
      (
        await deleteThread(
          new Request('http://t', { method: 'DELETE' }),
          params(T_A_U1)
        )
      ).status
    ).toBe(401);
    expect(fake.tables.platform_assistant_threads).toHaveLength(3);
  });
});

describe('POST /api/assistant/escalate', () => {
  it('escala o próprio fio e emite o evento uma vez', async () => {
    const res = await escalate(
      post('/api/assistant/escalate', { thread_id: T_A_U1 })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ escalationId: ESC, created: true });
    expect(h.emit).toHaveBeenCalledTimes(1);
    expect(fake.rpcCalls[0].args).toMatchObject({
      p_account_id: A,
      p_user_id: U1,
      p_locale: 'pt-BR',
    });
  });

  it('fio alheio: 404; corpo inválido: 400', async () => {
    expect(
      (await escalate(post('/api/assistant/escalate', { thread_id: T_A_U2 })))
        .status
    ).toBe(404);
    expect(
      (await escalate(post('/api/assistant/escalate', { thread_id: 'x' })))
        .status
    ).toBe(400);
    expect(h.emit).not.toHaveBeenCalled();
  });

  it('5 por hora por usuário', async () => {
    for (let i = 0; i < 5; i++) {
      expect(
        (await escalate(post('/api/assistant/escalate', { thread_id: T_A_U1 })))
          .status
      ).toBe(200);
    }
    const res = await escalate(
      post('/api/assistant/escalate', { thread_id: T_A_U1 })
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });
});
