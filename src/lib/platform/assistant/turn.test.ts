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
import { parseAssistantFeatures } from './features';
import type { AssistantClaim } from './quota';
import type { AssistantContext } from './session';
import type { AssistantStreamEvent } from './stream-protocol';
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
  features: parseAssistantFeatures(null),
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

describe('stream (SPEC 093 E-4 a E-7)', () => {
  const STREAMING: PlatformAssistantConfig = {
    ...CONFIG,
    features: parseAssistantFeatures({ streaming: true }),
  };

  /** Um provedor falso: uma lista por passo; `tool:nome` pede ferramenta. */
  const script =
    (steps: string[][], result: GenerateResult) =>
    async (args: GenerateArgs) => {
      steps.forEach((step, i) => {
        args.onProgress?.onStep?.(i + 1);
        for (const f of step) {
          if (f.startsWith('tool:')) args.onProgress?.onToolCall?.(f.slice(5));
          else args.onDelta?.(f);
        }
      });
      return result;
    };

  async function play(
    generate: (args: GenerateArgs) => Promise<GenerateResult>,
    over: Partial<TurnDeps> = {}
  ) {
    const events: AssistantStreamEvent[] = [];
    const h = harness({
      loadConfig: async () => STREAMING,
      generate: generate as unknown as TurnDeps['generate'],
      ...over,
    });
    const out = await runPlatformTurn(
      { ...INPUT, ctx: ctx(), onEvent: (e) => events.push(e) },
      h.deps
    );
    return { out, events, h };
  }

  /** Passa do mínimo que segura o começo (`stream-gate.ts`). */
  const LONG = 'Abra a tela de canais e confira o estado. '.repeat(5).trim();

  it('start, status e texto por linha, já mascarado; o gravado é o que saiu', async () => {
    const { out, events, h } = await play(
      script(
        [['Oi, Mar', `ia!\n${LONG}\nAbra Con`, 'figurações.']],
        answer(`Oi, Maria!\n${LONG}\nAbra Configurações.`)
      )
    );
    expect(events.map((e) => e.type)).toEqual([
      'start',
      'status',
      'status',
      'text',
      'text',
    ]);
    expect(events[1]).toEqual({ type: 'status', phase: 'retrieving' });
    expect(events[2]).toEqual({ type: 'status', phase: 'answering' });
    const shown = events
      .map((e) => (e.type === 'text' ? e.delta : ''))
      .join('');
    expect(JSON.stringify(events)).not.toContain('Maria');
    const rec = h.record.mock.calls[0][0] as RecordTurnArgs;
    expect(rec.assistantText).toBe(shown);
    expect(out).toMatchObject({
      status: 'ok',
      replaced: false,
      message: { content: shown },
    });
    expect(rec.telemetry).toMatchObject({
      outcome: 'answered',
      streamed: true,
      replaced: false,
      first_text_ms: 0,
    });
  });

  it('frase curta antes da ferramenta não aparece: sem reset e sem troca', async () => {
    const { events, out } = await play(
      script(
        [['Vou ver.\n', 'tool:get_channels_status'], ['Pronto.']],
        answer('Pronto.')
      )
    );
    expect(events.slice(2)).toEqual([
      { type: 'status', phase: 'answering' },
      { type: 'status', phase: 'tool', tool: 'get_channels_status' },
      { type: 'status', phase: 'answering' },
      { type: 'text', delta: 'Pronto.' },
    ]);
    expect(out).toMatchObject({ replaced: false });
  });

  it('texto longo antes da ferramenta: reset, estado só com o nome do catálogo', async () => {
    const { events, out } = await play(
      script(
        [
          [`${LONG}\n`, 'tool:get_channels_status'],
          ['tool:apaga_tudo com segredo'],
          ['Pronto.'],
        ],
        answer('Pronto.')
      )
    );
    expect(events.slice(2)).toEqual([
      { type: 'status', phase: 'answering' },
      { type: 'text', delta: LONG },
      { type: 'reset' },
      { type: 'status', phase: 'tool', tool: 'get_channels_status' },
      { type: 'status', phase: 'answering' },
      { type: 'status', phase: 'tool', tool: 'unknown' },
      { type: 'status', phase: 'answering' },
      { type: 'text', delta: 'Pronto.' },
    ]);
    expect(out).toMatchObject({ replaced: true });
  });

  it.each([
    ['handoff', [`${LONG}\n`, '[[HANDOFF]]'], answer(LONG, { handoff: true })],
    [
      'link_guard',
      [`${LONG}\n`, 'Veja https://evil.example/x'],
      answer(`${LONG}\nVeja https://evil.example/x`),
    ],
    [
      'step_limit',
      [`${LONG}\n`],
      answer(LONG, { handoff: true, stopReason: 'step_limit' }),
    ],
  ] as const)(
    'não coberto (%s) depois de texto: o final troca, e o motivo é gravado',
    async (reason, fragments, result) => {
      const { out, events, h } = await play(script([[...fragments]], result));
      expect(JSON.stringify(events)).not.toMatch(/HANDOFF|evil/);
      expect(out).toMatchObject({
        status: 'ok',
        escalated: true,
        replaced: true,
        message: { content: 'Encaminhei ao suporte.' },
      });
      expect(
        (h.record.mock.calls[0][0] as RecordTurnArgs).telemetry
      ).toMatchObject({
        outcome: 'not_covered',
        not_covered_reason: reason,
        replaced: true,
      });
    }
  );

  it('provedor cai no meio: quota devolvida, nada gravado no fio', async () => {
    const { out, events, h } = await play(async (args) => {
      args.onDelta?.(`${LONG}\nOutra`);
      throw new AiError('cut', { code: 'network_error' });
    });
    expect(out).toEqual({ status: 'provider_failed' });
    expect(events.at(-1)).toEqual({ type: 'text', delta: LONG });
    expect(h.release).toHaveBeenCalledTimes(1);
    expect(h.record).not.toHaveBeenCalled();
  });

  it('chave desligada ou provedor sem stream: nenhum evento e nada muda na chamada', async () => {
    for (const config of [
      CONFIG,
      { ...STREAMING, provider: 'openai' as const },
    ]) {
      const h = harness({ loadConfig: async () => config });
      const events: AssistantStreamEvent[] = [];
      const out = await runPlatformTurn(
        { ...INPUT, ctx: ctx(), onEvent: (e) => events.push(e) },
        h.deps
      );
      expect(events).toEqual([]);
      expect(out).not.toHaveProperty('replaced');
      const args = h.generate.mock.calls[0][0] as GenerateArgs;
      expect(args).not.toHaveProperty('onDelta');
      expect(args).not.toHaveProperty('onProgress');
    }
  });

  it('chave ligada sem quem ouça (JSON): também não muda', async () => {
    const h = harness({ loadConfig: async () => STREAMING });
    await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(h.generate.mock.calls[0][0]).not.toHaveProperty('onDelta');
  });

  it('recusa do claim ou config sumida: nenhum evento', async () => {
    const refused = await play(async () => answer('x'), {
      claim: async () => ({ ...OK_CLAIM, outcome: 'quota_exceeded' }),
    });
    expect(refused.events).toEqual([]);
    const gone = await play(async () => answer('x'), {
      loadConfig: async () => null,
    });
    expect(gone.events).toEqual([]);
    expect(gone.out).toEqual({ status: 'not_found' });
  });
});

describe('telemetria (SPEC 093 E-15)', () => {
  it('leva versão do prompt, trechos e ferramentas, sem texto nenhum', async () => {
    const CHUNK = 'cccccccc-1111-4000-8000-000000000001';
    const PROMPT = 'eeeeeeee-1111-4000-8000-000000000001';
    const h = harness({
      generate: (async () =>
        answer('Resposta SECRETA', {
          toolCalls: [
            {
              name: 'search_knowledge',
              status: 'ok',
              durationMs: 5,
              input: { query: 'busca SECRETA' },
            },
          ] as never,
          toolSources: [
            {
              chunkId: CHUNK,
              documentId: null,
              title: 'Título SECRETO',
              score: 0.5,
              origin: 'lexical',
              distance: null,
            },
          ],
        })) as unknown as TurnDeps['generate'],
    });
    h.admin.tables.platform_assistant_prompts = [
      { id: PROMPT, system_prompt: CONFIG.systemPrompt, created_at: '1' },
    ];
    await runPlatformTurn(
      { ...INPUT, message: 'pergunta SECRETA', ctx: ctx() },
      h.deps
    );
    const t = (h.record.mock.calls[0][0] as RecordTurnArgs).telemetry;
    expect(JSON.stringify(t)).not.toContain('SECRET');
    expect(t).toMatchObject({
      outcome: 'answered',
      prompt_version_id: PROMPT,
      streamed: false,
      first_text_ms: null,
      retrieval: [{ chunk_id: CHUNK, origin: 'lexical' }],
      tool_trace: [{ name: 'search_knowledge', status: 'ok', duration_ms: 5 }],
    });
  });

  it('gravação que falha deixa `record_failed` na linha de uso', async () => {
    const h = harness({
      record: (async () => ({ outcome: 'error' })) as TurnDeps['record'],
    });
    await runPlatformTurn({ ...INPUT, ctx: ctx() }, h.deps);
    expect(h.admin.tables.platform_assistant_usage).toEqual([
      expect.objectContaining({ outcome: 'record_failed', streamed: false }),
    ]);
  });
});

describe('formato e citações (SPEC 093 E-8, E-9)', () => {
  const DOC = 'eeeeeeee-0000-4000-8000-000000000001';
  const ALL_ON = {
    streaming: true,
    ui_v2: true,
    markdown: true,
    citations: true,
  };
  /** Uma linha longa, para o texto sair no meio do stream. */
  const LONG = 'Abra a tela de canais e confira o estado. '.repeat(5).trim();

  const guideStore = () =>
    ({
      scope: { kind: 'platform' },
      ingest: vi.fn(),
      search: vi.fn(async () => ({
        hits: ['Conectar', 'Reconectar'].map((s, i) => ({
          chunkId: `c${i}`,
          documentId: DOC,
          title: 'Canais',
          heading: `Canais › ${s}`,
          content: `Passo ${s}`,
          distance: null,
          lexicalRank: null,
          score: 1,
          origin: 'lexical' as const,
        })),
        searchFailed: false,
        usedEmbedding: false,
        embeddingFailed: false,
        knowledgeEmpty: false,
      })),
    }) as unknown as KnowledgeStore<PlatformSearchOptions>;

  async function play(
    text: string,
    opts: {
      features?: Record<string, boolean>;
      /** O painel novo manda `Accept: text/event-stream`. */
      newPanel?: boolean;
      threadId?: string;
      deps?: Partial<TurnDeps>;
    } = {}
  ) {
    const events: AssistantStreamEvent[] = [];
    let shown = '';
    const h = harness({
      loadConfig: async () => ({
        ...CONFIG,
        features: parseAssistantFeatures(opts.features ?? ALL_ON),
      }),
      storeFor: guideStore,
      generate: (async (args: GenerateArgs) => {
        args.onProgress?.onStep?.(1);
        for (const f of text.match(/[\s\S]{1,7}/g) ?? []) args.onDelta?.(f);
        return answer(text);
      }) as unknown as TurnDeps['generate'],
      ...opts.deps,
    });
    const spy = vi.fn(h.deps.generate as (a: GenerateArgs) => unknown);
    h.deps.generate = spy as unknown as TurnDeps['generate'];
    const out = await runPlatformTurn(
      {
        ...INPUT,
        threadId: opts.threadId ?? null,
        ctx: ctx(),
        ...(opts.newPanel === false
          ? {}
          : {
              onEvent: (e: AssistantStreamEvent) => {
                events.push(e);
                if (e.type === 'text') shown += e.delta;
              },
            }),
      },
      h.deps
    );
    if (out.status !== 'ok') throw new Error(out.status);
    const rec = h.record.mock.calls[0]?.[0] as RecordTurnArgs;
    const call = spy.mock.calls[0][0] as GenerateArgs;
    return { out, rec, call, events, shown };
  }

  it('widget atual com TODAS as chaves ligadas: prompt em texto puro, sem números, só títulos', async () => {
    const { out, rec, call } = await play('Abra Canais.', { newPanel: false });
    expect(call.systemPrompt).toContain('Plain text');
    expect(call.systemPrompt).not.toContain('**bold**');
    expect(call.systemPrompt).not.toContain('[1]');
    expect(call.systemPrompt).not.toContain(' n="');
    expect(out.message.sources).toEqual([{ title: 'Canais' }]);
    expect(rec.sources).toEqual([{ title: 'Canais' }]);
  });

  it('painel novo sem `ui_v2`: igual ao de hoje', async () => {
    const { out, call } = await play('Abra Canais.', {
      features: { ...ALL_ON, ui_v2: false },
    });
    expect(call.systemPrompt).toContain('Plain text');
    expect(call.systemPrompt).not.toContain(' n="');
    expect(out.message.sources).toEqual([{ title: 'Canais' }]);
  });

  it('cita: só os trechos citados, e a marca inventada some do stream e do gravado', async () => {
    const { out, rec, call, shown } = await play(
      `[9] ${LONG} [2].\nDepois salve [2, 7].\nFim [8].`
    );
    expect(call.systemPrompt).toContain('**bold**');
    expect(call.systemPrompt).toContain(
      '<knowledge_excerpt n="2" title="Canais">'
    );
    const text = `${LONG} [2].\nDepois salve [2].\nFim.`;
    expect(out.message.content).toBe(text);
    expect(rec.assistantText).toBe(text);
    expect(shown).toBe(text);
    expect(out.replaced).toBe(false);
    const cited = [
      { n: 2, title: 'Canais', section: 'Reconectar', document_id: DOC },
    ];
    expect(out.message.sources).toEqual(cited);
    expect(rec.sources).toEqual(cited);
  });

  it('sem marca válida cai nos títulos recuperados', async () => {
    const { out } = await play('Abra Canais [9].');
    expect(out.message.content).toBe('Abra Canais.');
    expect(out.message.sources).toEqual([{ title: 'Canais' }]);
  });

  it('`streaming` desligada: JSON com citações, nenhum evento', async () => {
    const { out, events } = await play('Abra Canais [1][9].', {
      features: { ...ALL_ON, streaming: false },
    });
    expect(events).toEqual([]);
    expect(out.message.content).toBe('Abra Canais [1].');
    expect(out.message.sources).toMatchObject([{ n: 1, section: 'Conectar' }]);
  });

  it('só `markdown`: sem números e `[n]` não é tocado', async () => {
    const { out, call } = await play('Digite [9].', {
      features: { ...ALL_ON, citations: false },
    });
    expect(call.systemPrompt).toContain('**bold**');
    expect(call.systemPrompt).not.toContain(' n="');
    expect(out.message.content).toBe('Digite [9].');
  });

  it('resposta que era só uma marca inventada não é resposta', async () => {
    const { out } = await play('[9]');
    expect(out.message).toMatchObject({
      content: INPUT.notCoveredText,
      sources: [],
    });
  });

  it('o histórico vai ao modelo sem os números do turno anterior', async () => {
    const seed = adminSeed();
    seed.platform_assistant_messages[1].content = 'resposta antiga [2].';
    const { call } = await play('ok', {
      threadId: T1,
      deps: { admin: assistantFakeDb(seed).db },
    });
    expect(call.messages[1]).toEqual({
      role: 'assistant',
      content: 'resposta antiga.',
    });
  });
});

describe('contexto de tela e botões (SPEC 093 F5)', () => {
  const BC = 'eeeeeeee-0000-4000-8000-0000000000b1';
  const ON = {
    streaming: true,
    ui_v2: true,
    screen_context: true,
    actions: true,
  };
  const SCREEN = {
    module: 'broadcast',
    route: '/broadcasts',
    facts: { status: 'failed', failed: 37, name: 'Maria Souza' },
    refs: { broadcast_id: BC },
  };
  const REPLY = 'Abra o plano.\n[[ACTION:navigate:plan]]';

  async function play(
    opts: {
      features?: Record<string, boolean>;
      screen?: unknown;
      acceptsActions?: boolean;
      text?: string;
      diagnostics?: string[];
      /** Diagnóstico que o modelo chama antes de responder. */
      call?: string;
      accountDb?: SupabaseClient;
      stream?: boolean;
    } = {}
  ) {
    const text = opts.text ?? REPLY;
    let toolResult: unknown;
    const generate = vi.fn(async (args: GenerateArgs) => {
      const tool = args.tools?.find((t) => t.key === opts.call);
      if (tool) {
        toolResult = await tool.handler(args.toolContext!, {});
      }
      args.onProgress?.onStep?.(1);
      for (const f of text.match(/[\s\S]{1,5}/g) ?? []) args.onDelta?.(f);
      return answer(text);
    });
    const h = harness({
      loadConfig: async () => ({
        ...CONFIG,
        features: parseAssistantFeatures(opts.features ?? ON),
      }),
      loadDiagnostics: (async () =>
        opts.diagnostics ?? []) as unknown as TurnDeps['loadDiagnostics'],
      generate: generate as unknown as TurnDeps['generate'],
    });
    const events: AssistantStreamEvent[] = [];
    const base = ctx();
    const out = await runPlatformTurn(
      {
        ...INPUT,
        ctx: opts.accountDb ? { ...base, supabase: opts.accountDb } : base,
        screen: 'screen' in opts ? opts.screen : SCREEN,
        acceptsActions: opts.acceptsActions ?? true,
        ...(opts.stream === false
          ? {}
          : { onEvent: (e: AssistantStreamEvent) => void events.push(e) }),
      },
      h.deps
    );
    if (out.status !== 'ok') throw new Error(out.status);
    return {
      out,
      rec: h.record.mock.calls[0][0] as RecordTurnArgs,
      prompt: generate.mock.calls[0][0].systemPrompt,
      shown: events.map((e) => (e.type === 'text' ? e.delta : '')).join(''),
      toolResult,
    };
  }

  it('a tela entra em palavras do catálogo; a referência não vai ao modelo nem ao registro', async () => {
    const r = await play({ diagnostics: ['get_recent_broadcast_failures'] });
    expect(r.prompt).toContain('module broadcast; page /broadcasts');
    expect(r.prompt).toContain('status failed; failed 37');
    expect(r.prompt).toContain('get_recent_broadcast_failures returns it');
    expect(r.prompt).not.toContain('Maria');
    expect(JSON.stringify([r.prompt, r.rec, r.out])).not.toContain(BC);
    expect(r.rec.telemetry?.screen_module).toBe('broadcast');
  });

  it('chave desligada ou tela inválida: como se não tivesse vindo', async () => {
    for (const o of [
      { features: { ...ON, screen_context: false } },
      { screen: 'lixo' },
      { screen: { ...SCREEN, route: '/admin' } },
      { screen: undefined },
    ]) {
      const r = await play(o);
      expect(r.prompt).not.toContain('Screen the user is on');
      expect(r.rec.telemetry?.screen_module).toBeNull();
    }
  });

  it('o botão sai do texto, vai na resposta e no gravado', async () => {
    const r = await play();
    const actions = [{ id: 'act_1', name: 'navigate', args: { to: 'plan' } }];
    expect(r.out.message).toMatchObject({ content: 'Abra o plano.', actions });
    expect(r.rec).toMatchObject({ assistantText: 'Abra o plano.', actions });
    expect(r.shown).not.toContain('ACTION');
  });

  it('chave desligada ou cliente que não desenha: nada é oferecido, e o marcador sai', async () => {
    for (const o of [
      { features: { ...ON, actions: false } },
      { acceptsActions: false },
    ]) {
      const r = await play(o);
      expect(r.prompt).not.toContain('[[ACTION');
      expect(r.out.message).toMatchObject({
        content: 'Abra o plano.',
        actions: [],
      });
    }
  });

  it('sem stream também oferece e limpa', async () => {
    const r = await play({ stream: false });
    expect(r.out.message).toMatchObject({ content: 'Abra o plano.' });
    expect(r.out.message.actions).toHaveLength(1);
  });

  it('resposta só com marcador é vazia: texto fixo, sem botão', async () => {
    const r = await play({ text: '[[ACTION:navigate:plan]]' });
    expect(r.out.message.content).toBe(INPUT.notCoveredText);
    expect(r.out.message.actions).toEqual([]);
  });

  it('open_record: o apelido do diagnóstico vira o registro; o modelo nunca vê o id', async () => {
    const fake = assistantFakeDb({
      broadcasts: [
        {
          id: BC,
          account_id: A,
          name: 'Natal',
          status: 'failed',
          failed_count: 3,
          created_at: '2026-12-31T10:00:00Z',
        },
      ],
      broadcast_recipients: [],
    });
    const r = await play({
      diagnostics: ['get_recent_broadcast_failures'],
      call: 'get_recent_broadcast_failures',
      accountDb: fake.db,
      text: 'Veja o disparo.\n[[ACTION:open_record:b1]]\n[[ACTION:open_record:b2]]',
    });
    expect(r.toolResult).toMatchObject({
      ok: true,
      data: { on_screen: { record: 'b1', name: 'Natal' } },
    });
    expect(JSON.stringify(r.toolResult)).not.toContain(BC);
    expect(r.prompt).toContain('- open_record');
    expect(r.out.message.actions).toEqual([
      { id: 'act_1', name: 'open_record', args: { kind: 'broadcast', id: BC } },
    ]);
  });
});
