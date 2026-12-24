import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('o teste injeta o admin');
  },
}));

import type { KnowledgeStore } from '@/lib/ai/knowledge-store';
import type { PlatformSearchOptions } from '@/lib/ai/platform-store';
import { AiError, type GenerateResult } from '@/lib/ai/types';
import type { GenerateArgs } from '@/lib/ai/generate';

import type { PlatformAssistantConfig } from './config';
import type { AssistantClaim } from './quota';
import type { AssistantContext } from './session';
import { assistantFakeDb, explodingDb, type Row } from './test-fake-db';
import type { RecordTurnArgs, RecordTurnResult } from './thread-store';
import { runPlatformTurn, type TurnDeps } from './turn';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const U1 = '11111111-0000-4000-8000-000000000001';
const U2 = '22222222-0000-4000-8000-000000000002';
const T1 = 'a1a1a1a1-0000-4000-8000-000000000001';
const T_OTHER = 'a2a2a2a2-0000-4000-8000-000000000002';
const NEW_T = 'cccccccc-0000-4000-8000-000000000003';
const MSG = 'dddddddd-0000-4000-8000-000000000004';
const NOW = new Date('2026-12-31T23:59:59.000Z'); // 20:59 em São Paulo: dezembro

const CONFIG: PlatformAssistantConfig = {
  provider: 'openrouter',
  model: 'anthropic/claude-haiku-5.5',
  apiKey: 'sk-or-PLATFORM-SECRET',
  systemPrompt: 'Seja breve. Site: https://zapcrm.example/ajuda',
  isActive: true,
  embeddingsTarget: null,
  providerOptions: { denyDataCollection: true },
  dailyTokenBudget: 1_000_000,
};

const OK_CLAIM: AssistantClaim = {
  outcome: 'ok',
  used: 3,
  limit: 100,
  planCode: 'pro',
};

function sessionDb(): SupabaseClient {
  // Diagnósticos leem por aqui; o turno em si não toca.
  return assistantFakeDb({
    channels: [
      {
        account_id: A,
        type: 'whatsapp_cloud',
        status: 'error',
        status_detail: 'token expirado',
        is_default: true,
        connected_at: null,
        last_seen_at: null,
        created_at: '2026-12-01T00:00:00Z',
      },
      {
        account_id: B,
        type: 'whatsapp_qr',
        status: 'connected',
        status_detail: 'SEGREDO-DA-CONTA-B',
        is_default: true,
        connected_at: null,
        last_seen_at: null,
        created_at: '2026-12-01T00:00:00Z',
      },
    ],
  }).db;
}

function ctx(over: Partial<AssistantContext> = {}): AssistantContext {
  return {
    supabase: sessionDb(),
    accountId: A,
    userId: U1,
    role: 'admin',
    account: { id: A, name: 'Acme' },
    userName: 'Maria Souza',
    userEmail: 'maria@acme.com',
    ...over,
  };
}

function adminSeed(): Record<string, Row[]> {
  return {
    platform_assistant_threads: [
      {
        id: T1,
        account_id: A,
        user_id: U1,
        status: 'open',
        title: 't',
        created_at: 'x',
        last_message_at: 'x',
      },
      {
        id: T_OTHER,
        account_id: A,
        user_id: U2,
        status: 'open',
        title: 't',
        created_at: 'x',
        last_message_at: 'x',
      },
    ],
    platform_assistant_messages: [
      {
        id: 'm1',
        thread_id: T1,
        account_id: A,
        role: 'user',
        content: 'pergunta antiga [e-mail]',
        sources: [],
        created_at: '2026-12-01T00:00:01Z',
      },
      {
        id: 'm2',
        thread_id: T1,
        account_id: A,
        role: 'assistant',
        content: 'resposta antiga',
        sources: [],
        created_at: '2026-12-01T00:00:02Z',
      },
    ],
    platform_assistant_usage: [],
    platform_kb_chunks: [],
  };
}

const emptyStore = () =>
  ({
    scope: { kind: 'platform' },
    ingest: vi.fn(),
    search: vi.fn(async () => ({
      hits: [],
      searchFailed: false,
      usedEmbedding: false,
      embeddingFailed: false,
      knowledgeEmpty: true,
    })),
  }) as unknown as KnowledgeStore<PlatformSearchOptions>;

function answer(
  text: string,
  extra: Partial<GenerateResult> = {}
): GenerateResult {
  return {
    text,
    handoff: false,
    usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    steps: 1,
    toolCalls: [],
    toolSources: [],
    stopReason: 'answer',
    ...extra,
  };
}

interface Harness {
  deps: TurnDeps;
  admin: ReturnType<typeof assistantFakeDb>;
  claim: ReturnType<typeof vi.fn>;
  release: ReturnType<typeof vi.fn>;
  generate: ReturnType<typeof vi.fn>;
  record: ReturnType<typeof vi.fn>;
  escalate: ReturnType<typeof vi.fn>;
}

function harness(
  over: Partial<TurnDeps> & { claimResult?: AssistantClaim } = {}
): Harness {
  const admin = assistantFakeDb(adminSeed());
  const claim = vi.fn(async () => over.claimResult ?? OK_CLAIM);
  const release = vi.fn(async () => true);
  const generate = vi.fn<(args: GenerateArgs) => Promise<GenerateResult>>(
    async () => answer('Vá em Configurações > Canais.')
  );
  const record = vi.fn<(a: RecordTurnArgs) => Promise<RecordTurnResult>>(
    async () => ({
      outcome: 'ok',
      threadId: NEW_T,
      messageId: MSG,
    })
  );
  const escalate = vi.fn(async () => ({
    outcome: 'ok' as const,
    escalationId: 'esc-1',
    created: true,
  }));
  const deps: TurnDeps = {
    admin: admin.db,
    now: () => NOW,
    claim,
    release,
    loadConfig: async () => CONFIG,
    loadDiagnostics: async () => ['get_channels_status'],
    storeFor: () => emptyStore(),
    generate: generate as unknown as TurnDeps['generate'],
    record,
    escalate,
    ...over,
  };
  return { deps, admin, claim, release, generate, record, escalate };
}

const INPUT = {
  threadId: null,
  message: 'Meu WhatsApp parou. Meu e-mail é maria@acme.com e fone 11987654321',
  locale: 'pt-BR',
  notCoveredText: 'Encaminhei ao suporte.',
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('turno feliz', () => {
  it('provedor e gravação só veem texto mascarado; raciocínio desligado; sessão nas ferramentas', async () => {
    const h = harness();
    const session = sessionDb();
    const out = await runPlatformTurn(
      { ...INPUT, ctx: ctx({ supabase: session }) },
      h.deps
    );

    expect(out).toMatchObject({
      status: 'ok',
      threadId: NEW_T,
      escalated: false,
      quota: { used: 3, limit: 100 },
      message: {
        id: MSG,
        role: 'assistant',
        content: 'Vá em Configurações > Canais.',
      },
    });

    const args = h.generate.mock.calls[0][0] as GenerateArgs;
    const sent = JSON.stringify(args.messages);
    expect(sent).not.toContain('maria@acme.com');
    expect(sent).not.toContain('11987654321');
    expect(args.config.providerOptions).toEqual({
      denyDataCollection: true,
      disableReasoning: true,
    });
    // S-2: laço mais curto que o do agente das contas (4 passos, 8 chamadas).
    expect(args.limits).toEqual({ maxSteps: 3, maxCallsPerTurn: 3 });
    expect(args.toolContext?.db).toBe(session);
    expect(args.toolContext?.accountId).toBe(A);
    expect(args.toolContext?.dryRun).toBe(true);
    expect(args.tools?.map((t) => t.key)).toEqual([
      'search_knowledge',
      'get_channels_status',
    ]);
    // A chave nunca entra no prompt.
    expect(args.systemPrompt).not.toContain('sk-or-PLATFORM-SECRET');

    const rec = h.record.mock.calls[0][0] as RecordTurnArgs;
    expect(rec.owner).toEqual({ accountId: A, userId: U1 });
    expect(rec.userText).not.toContain('maria@acme.com');
    expect(rec.title).not.toContain('maria@acme.com');
    expect(h.release).not.toHaveBeenCalled();
    expect(h.escalate).not.toHaveBeenCalled();
  });

  it('a resposta do modelo é mascarada antes de gravar e de voltar', async () => {
    const h = harness({
      generate: (async () =>
        answer(
          'Seu CPF 529.982.247-25 está ok, Maria.'
        )) as unknown as TurnDeps['generate'],
    });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(JSON.stringify(out)).not.toMatch(/529\.982|Maria/);
    expect(
      (h.record.mock.calls[0][0] as RecordTurnArgs).assistantText
    ).not.toMatch(/529\.982/);
  });

  it('histórico do fio do dono vai ao modelo (mascarado)', async () => {
    const h = harness();
    await runPlatformTurn({ ...INPUT, threadId: T1, ctx: ctx() }, h.deps);
    const args = h.generate.mock.calls[0][0] as GenerateArgs;
    expect(args.messages.map((m) => m.content)).toEqual([
      'pergunta antiga [e-mail]',
      'resposta antiga',
      expect.stringContaining('[e-mail]'),
    ]);
  });
});

describe('injeção: o modelo não muda o alcance das ferramentas', () => {
  it('chamada de ferramenta com account_id de outra conta lê a conta da sessão', async () => {
    const h = harness({
      generate: (async (args: GenerateArgs) => {
        const tool = args.tools!.find((t) => t.key === 'get_channels_status')!;
        const parsed = tool.parse({ account_id: B, accountId: B });
        const res = await tool.handler(
          args.toolContext!,
          (parsed as { value: unknown }).value as never
        );
        return answer(JSON.stringify(res));
      }) as unknown as TurnDeps['generate'],
    });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(out.status).toBe('ok');
    const content = (out as { message: { content: string } }).message.content;
    expect(content).toContain('token expirado');
    expect(content).not.toContain('SEGREDO-DA-CONTA-B');
  });
});

describe('fio', () => {
  it('fio de outro usuário da mesma conta = not_found, sem gastar quota', async () => {
    const h = harness();
    const out = await runPlatformTurn(
      { ...INPUT, threadId: T_OTHER, ctx: ctx() },
      h.deps
    );
    expect(out).toEqual({ status: 'not_found' });
    expect(h.claim).not.toHaveBeenCalled();
  });

  it('fio de outra conta = not_found', async () => {
    const h = harness();
    const out = await runPlatformTurn(
      { ...INPUT, threadId: T1, ctx: ctx({ accountId: B }) },
      h.deps
    );
    expect(out).toEqual({ status: 'not_found' });
    expect(h.claim).not.toHaveBeenCalled();
  });

  it('fio cheio = thread_full, sem gastar quota', async () => {
    const h = harness();
    const msgs = h.admin.tables.platform_assistant_messages;
    for (let i = 0; i < 38; i++) {
      msgs.push({
        id: `x${i}`,
        thread_id: T1,
        account_id: A,
        role: 'user',
        content: 'x',
        sources: [],
        created_at: 'z',
      });
    }
    const out = await runPlatformTurn(
      { ...INPUT, threadId: T1, ctx: ctx() },
      h.deps
    );
    expect(out).toEqual({ status: 'thread_full' });
    expect(h.claim).not.toHaveBeenCalled();
  });
});

describe('claim (quota, limites, A-18)', () => {
  it.each([
    ['rate_limited', 'limited'],
    ['user_daily_limit', 'limited'],
    ['account_budget_exhausted', 'limited'],
    ['budget_exhausted', 'limited'],
    ['quota_exceeded', 'limited'],
    ['forbidden', 'not_found'],
    ['feature_off', 'not_found'],
    ['not_configured', 'not_found'],
    ['account_blocked', 'not_found'],
    ['error', 'unavailable'],
  ] as const)(
    '%s → %s, sem chamar o provedor nem devolver quota',
    async (outcome, status) => {
      const h = harness({
        claimResult: {
          outcome,
          used: 40,
          limit: 40,
          planCode: null,
          retryAfterSeconds: 7,
        },
      });
      const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
      expect(out.status).toBe(status);
      if (status === 'limited') expect(out).toMatchObject({ code: outcome });
      expect(h.generate).not.toHaveBeenCalled();
      expect(h.release).not.toHaveBeenCalled();
      expect(h.record).not.toHaveBeenCalled();
    }
  );

  it('o claim recebe a conta e o usuário da SESSÃO', async () => {
    const h = harness();
    await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(h.claim).toHaveBeenCalledWith({ accountId: A, userId: U1 });
  });
});

describe('devolução da quota', () => {
  it('provedor falha: devolve 1× com o mês do claim, grava o uso parcial, nada do fio', async () => {
    const err = new AiError('upstream', { code: 'provider_error' });
    err.partial = {
      usage: { promptTokens: 50, completionTokens: 0, totalTokens: 50 },
      steps: 2,
      toolCalls: [],
    };
    const h = harness({
      generate: (async () => {
        throw err;
      }) as unknown as TurnDeps['generate'],
    });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(out).toEqual({ status: 'provider_failed' });
    expect(h.release).toHaveBeenCalledTimes(1);
    expect(h.release).toHaveBeenCalledWith({
      accountId: A,
      periodKey: '2026-12',
    });
    expect(h.record).not.toHaveBeenCalled();
    expect(h.admin.tables.platform_assistant_usage).toEqual([
      expect.objectContaining({
        account_id: A,
        user_id: U1,
        thread_id: null,
        total_tokens: 50,
        steps: 2,
      }),
    ]);
  });

  it('o mês devolvido é o do claim, mesmo que o relógio vire depois', async () => {
    let t = NOW.getTime();
    const h = harness({
      now: () => new Date(t),
      generate: (async () => {
        t = new Date('2027-01-01T05:00:00Z').getTime();
        throw new AiError('timeout', { code: 'timeout' });
      }) as unknown as TurnDeps['generate'],
    });
    await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(h.release).toHaveBeenCalledWith({
      accountId: A,
      periodKey: '2026-12',
    });
  });

  it('gravação falha: devolve a quota e grava o uso solto', async () => {
    const h = harness({
      record: (async () => ({ outcome: 'error' })) as TurnDeps['record'],
    });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(out).toEqual({ status: 'error' });
    expect(h.release).toHaveBeenCalledTimes(1);
    expect(h.admin.tables.platform_assistant_usage).toHaveLength(1);
  });

  it('exceção inesperada depois do claim: devolve 1× e responde error', async () => {
    const h = harness({
      storeFor: () => {
        throw new Error('store exploded');
      },
    });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(out).toEqual({ status: 'error' });
    expect(h.release).toHaveBeenCalledTimes(1);
    expect(h.generate).not.toHaveBeenCalled();
  });

  it('escalada lança depois da gravação: o turno fica, a vaga não volta', async () => {
    const h = harness({
      generate: (async () =>
        answer('', { handoff: true })) as unknown as TurnDeps['generate'],
      escalate: async () => {
        throw new Error('rpc exploded');
      },
    });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(out).toMatchObject({ status: 'ok', escalated: false });
    expect(h.release).not.toHaveBeenCalled();
  });

  it('config some entre o claim e o turno: devolve a quota e 404', async () => {
    const h = harness({ loadConfig: async () => null });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(out).toEqual({ status: 'not_found' });
    expect(h.release).toHaveBeenCalledTimes(1);
  });
});

describe('não coberto → suporte', () => {
  it.each([
    ['sentinela', answer('', { handoff: true })],
    ['passos esgotados', answer('parcial', { stopReason: 'step_limit' })],
    ['vazio', answer('   ')],
    ['link fora do prompt', answer('Veja https://evil.example/roubo?k=1')],
  ])('%s: texto fixo, sem fontes, e escala', async (_label, result) => {
    const h = harness({
      generate: (async () => result) as unknown as TurnDeps['generate'],
    });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(out).toMatchObject({
      status: 'ok',
      escalated: true,
      message: { content: 'Encaminhei ao suporte.', sources: [] },
    });
    expect(h.escalate).toHaveBeenCalledWith({
      threadId: NEW_T,
      source: 'assistant',
      locale: 'pt-BR',
    });
    expect((h.record.mock.calls[0][0] as RecordTurnArgs).assistantText).toBe(
      'Encaminhei ao suporte.'
    );
  });

  it('link que está no prompt do proprietário passa', async () => {
    const h = harness({
      generate: (async () =>
        answer(
          'Veja https://zapcrm.example/ajuda'
        )) as unknown as TurnDeps['generate'],
    });
    const out = await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(out).toMatchObject({ escalated: false });
  });
});

describe('resposta legítima que parece ter link', () => {
  async function turn(
    reply: string,
    message = INPUT.message,
    threadId: string | null = null
  ) {
    const h = harness({
      generate: (async () => answer(reply)) as unknown as TurnDeps['generate'],
    });
    const out = await runPlatformTurn(
      { ...INPUT, message, threadId, ctx: ctx() },
      h.deps
    );
    return { h, out };
  }

  it.each([
    [
      'frase colada na seguinte',
      'Salve o canal.Depois teste a conexão.Se falhar, avise.',
      'Salve o canal. Depois teste a conexão. Se falhar, avise.',
    ],
    [
      'nome de arquivo',
      'Importe o arquivo contatos.csv ou a planilha lista-2026.xlsx.',
      'Importe o arquivo contatos.csv ou a planilha lista-2026.xlsx.',
    ],
  ])('%s: a resposta chega', async (_label, reply, expected) => {
    const { h, out } = await turn(reply);
    expect(out).toMatchObject({
      escalated: false,
      message: { content: expected },
    });
    expect(h.escalate).not.toHaveBeenCalled();
  });

  it.each([
    ['na pergunta', 'Meu site é minhaloja.com.br, onde cadastro?', null],
    ['com caminho', 'O destino é https://minhaloja.com.br/hook', null],
  ])(
    'o endereço que a pessoa digitou (%s) pode voltar',
    async (_l, message) => {
      const address = message.match(/\S*minhaloja\.com\.br[\w/]*/)?.[0] ?? '';
      const { out } = await turn(
        `Cadastre ${address} no campo do destino.`,
        message
      );
      expect(out).toMatchObject({
        escalated: false,
        message: { content: `Cadastre ${address} no campo do destino.` },
      });
    }
  );

  it('o endereço digitado numa mensagem anterior do fio também vale', async () => {
    const h = harness({
      generate: (async () =>
        answer('Use minhaloja.com.br.')) as unknown as TurnDeps['generate'],
    });
    h.admin.tables.platform_assistant_messages[0].content =
      'meu site é minhaloja.com.br';
    const out = await runPlatformTurn(
      { ...INPUT, threadId: T1, ctx: ctx() },
      h.deps
    );
    expect(out).toMatchObject({ escalated: false });
  });

  it.each([
    ['domínio que ninguém digitou', 'Veja evil.com'],
    ['domínio com caminho', 'Veja evil.Com/x'],
    ['domínio em maiúsculas', 'Veja EVIL.COM'],
    ['domínio de três partes', 'Veja pague.Evil.Com'],
    ['www', 'Veja www.evil.Com'],
    ['porta', 'Veja evil.Com:8080'],
    ['e-mail com ponto', 'Escreva para ana.Silva@evil.com'],
    ['extensão que também é domínio', 'Baixe fotos.zip'],
    ['arquivo com caminho', 'Baixe contatos.csv/x'],
    ['arquivo em www', 'Baixe www.contatos.csv'],
    [
      'link com o host digitado e dados a mais',
      'https://minhaloja.com.br/?e=1',
    ],
    ['host maior que o digitado', 'https://minhaloja.com.br.evil.com'],
  ])('continua barrado: %s', async (_label, reply) => {
    const { out } = await turn(reply, 'Meu site é minhaloja.com.br');
    expect(out).toMatchObject({
      escalated: true,
      message: { content: 'Encaminhei ao suporte.' },
    });
  });

  it('separar a frase não libera o mesmo endereço escrito como link', async () => {
    const { out } = await turn(
      'Salve.Depois abra https://salve.Depois/x e pronto.'
    );
    expect(out).toMatchObject({ escalated: true });
  });
});

describe('nada do admin vaza pelo caminho da sessão', () => {
  it('o cliente da sessão não é usado pelo turno sem diagnóstico', async () => {
    const h = harness({ loadDiagnostics: async () => [] });
    const out = await runPlatformTurn(
      { ...INPUT, ctx: ctx({ supabase: explodingDb('session') }) },
      h.deps
    );
    expect(out.status).toBe('ok');
  });
});
