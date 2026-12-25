import { describe, expect, it, vi } from 'vitest';

import type { GenerateArgs } from '@/lib/ai/generate';
import type { GenerateResult, KnowledgeHit } from '@/lib/ai/types';

import type { PlatformStoreFactory } from '../compose';
import type { PlatformAssistantConfig } from '../config';
import { parseScreenContext } from '../screen/catalog';
import {
  EVAL_TIME_BUDGET_MS,
  parseEvalRun,
  runAssistantEval,
  type EvalDeps,
  type EvalRunInput,
} from './eval-service';
import { makeFakeDb, type Responder } from './test-support';

const VERSION = '55555555-5555-4555-8555-555555555555';
const NOW = new Date('2026-12-25T02:30:00Z'); // 23h30 do dia 24 em São Paulo
const FIXED = 'Vou encaminhar ao suporte.';

const user = (content: string) => ({ role: 'user' as const, content });
const kase = (id: string, content = 'Como conecto um canal?') => ({
  id,
  messages: [user(content)],
});

const CONFIG = {
  provider: 'openrouter',
  model: 'modelo-x',
  apiKey: 'sk-SEGREDO',
  systemPrompt: 'Prompt em vigor',
  isActive: false,
  embeddingsTarget: null,
  providerOptions: { denyDataCollection: true },
  dailyTokenBudget: 1000,
  features: {},
} as unknown as PlatformAssistantConfig;

const HIT: KnowledgeHit = {
  chunkId: 'c-1',
  documentId: 'd-1',
  title: 'Canais',
  heading: 'Canais › Conectar',
  content: 'Passo 1',
  score: 0.03,
  origin: 'both',
  distance: 0.3,
  lexicalRank: 0.1,
};

const storeFor =
  (over: Record<string, unknown> = {}): PlatformStoreFactory =>
  () => ({
    scope: { kind: 'platform' },
    ingest: async () => {
      throw new Error('no');
    },
    search: async () => ({
      hits: [HIT],
      searchFailed: false,
      usedEmbedding: true,
      embeddingFailed: false,
      knowledgeEmpty: false,
      ...over,
    }),
  });

const reply = (over: Partial<GenerateResult> = {}): GenerateResult => ({
  text: 'Abra Canais.',
  handoff: false,
  usage: { promptTokens: 90, completionTokens: 10, totalTokens: 100 },
  steps: 1,
  toolCalls: [],
  toolSources: [],
  stopReason: 'answer',
  ...over,
});

function setup(
  generate: (args: GenerateArgs) => Promise<GenerateResult>,
  opts: { responder?: Responder; deps?: EvalDeps } = {}
) {
  const fake = makeFakeDb(
    (op) =>
      opts.responder?.(op) ?? {
        data:
          op.table === 'platform_kb_chunks'
            ? [{ id: 'c-1', heading: 'Canais › Conectar' }]
            : op.table === 'platform_assistant_prompts'
              ? null
              : [],
      }
  );
  const gen = vi.fn(generate);
  const run = (input: Partial<EvalRunInput>, signal?: AbortSignal) =>
    runAssistantEval(
      { db: fake.db, actor: 'console:dono@zap.com', userId: 'u1' },
      {
        cases: [kase('A01')],
        promptVersionId: null,
        planCode: 'professional',
        ...input,
      },
      { locale: 'pt-BR', notCoveredText: FIXED, signal },
      {
        generate: gen as unknown as EvalDeps['generate'],
        storeFor: storeFor(),
        loadConfig: async () => CONFIG,
        now: () => NOW,
        ...opts.deps,
      }
    );
  return { fake, gen, run };
}

async function okData<T>(p: Promise<{ ok: boolean } & object>): Promise<T> {
  const r = (await p) as { ok: boolean; data?: T; error?: string };
  if (!r.ok) throw new Error(r.error);
  return r.data as T;
}
type Report = Extract<
  Awaited<ReturnType<typeof runAssistantEval>>,
  { ok: true }
>['data'];

describe('parseEvalRun', () => {
  const body = (over: Record<string, unknown> = {}) => ({
    cases: [kase('A01')],
    confirm: true,
    ...over,
  });

  it('aceita o corpo do contrato; o plano tem padrão', () => {
    expect(parseEvalRun(body({ prompt_version_id: VERSION }))).toEqual({
      ok: true,
      data: {
        cases: [kase('A01')],
        promptVersionId: VERSION,
        planCode: 'professional',
      },
    });
  });

  it.each([[undefined], [false], ['true'], [1]])(
    'confirm = %j: recusa com código próprio',
    (confirm) => {
      expect(parseEvalRun(body({ confirm }))).toMatchObject({
        ok: false,
        status: 400,
        code: 'confirmation_required',
      });
    }
  );

  it.each([
    ['corpo que não é objeto', []],
    ['campo desconhecido', body({ account_id: 'x' })],
    ['sem casos', body({ cases: [] })],
    [
      '51 casos',
      body({ cases: Array.from({ length: 51 }, (_, i) => kase(`c${i}`)) }),
    ],
    ['id repetido', body({ cases: [kase('a'), kase('a')] })],
    ['id vazio', body({ cases: [kase(' ')] })],
    ['pergunta vazia', body({ cases: [kase('a', '  ')] })],
    ['pergunta longa', body({ cases: [kase('a', 'x'.repeat(2001))] })],
    [
      'termina no assistente',
      body({
        cases: [
          {
            id: 'a',
            messages: [user('x'), { role: 'assistant', content: 'y' }],
          },
        ],
      }),
    ],
    [
      'papel system',
      body({
        cases: [{ id: 'a', messages: [{ role: 'system', content: 'x' }] }],
      }),
    ],
    ['versão que não é UUID', body({ prompt_version_id: 'v4' })],
    ['plano inválido', body({ plan_code: 'a b' })],
  ])('%s = 400', (_label, input) => {
    expect(parseEvalRun(input)).toMatchObject({ ok: false, status: 400 });
  });
});

describe('runAssistantEval', () => {
  it('roda como o widget, sem diagnóstico, sem conta e sem gravar conversa', async () => {
    const { fake, gen, run } = setup(async () =>
      reply({
        text: 'Abra Canais. Fale com ana@exemplo.com',
        toolCalls: [
          {
            step: 1,
            name: 'search_knowledge',
            arguments: { query: 'segredo' },
            status: 'ok',
            durationMs: 12.4,
          },
        ],
        toolSources: [
          { chunkId: 'c-1', documentId: 'd-1', title: 'Canais', score: 1 },
          { chunkId: 'c-2', documentId: 'd-2', title: 'Planos', score: 1 },
        ],
      })
    );
    const data = await okData<Report>(
      run({
        cases: [
          {
            id: 'A01',
            messages: [
              user('meu email é bia@exemplo.com'),
              { role: 'assistant', content: 'Certo.' },
              user('E o canal?'),
            ],
          },
        ],
      })
    );

    const args = gen.mock.calls[0][0];
    expect(args.messages[0].content).toBe('meu email é [e-mail]');
    expect(args.tools?.map((t) => t.key)).toEqual(['search_knowledge']);
    expect(args.limits).toEqual({ maxSteps: 3, maxCallsPerTurn: 3 });
    expect(args.config.providerOptions.disableReasoning).toBe(true);
    expect(args.systemPrompt).toContain('Prompt em vigor');
    expect(args.systemPrompt).toContain('plan code professional');
    // A-8: nenhum cliente de banco ao alcance de uma leitura "da conta".
    expect(() => args.toolContext!.db.from('contacts')).toThrow(
      /no customer session/
    );

    expect(data.results).toEqual([
      {
        id: 'A01',
        status: 'answered',
        answer: 'Abra Canais. Fale com [e-mail]',
        not_covered_reason: null,
        discarded_answer: null,
        error_code: null,
        sources: [],
        actions: [],
        retrieval: 'ok',
        chunks: [
          {
            document_id: 'd-1',
            chunk_id: 'c-1',
            title: 'Canais',
            section: 'Conectar',
            score: 0.03,
            origin: 'both',
            distance: 0.3,
            via: 'prompt',
          },
          expect.objectContaining({
            chunk_id: 'c-2',
            section: null,
            via: 'tool',
          }),
        ],
        tools: [{ name: 'search_knowledge', status: 'ok', duration_ms: 12 }],
        usage: {
          prompt_tokens: 90,
          completion_tokens: 10,
          total_tokens: 100,
          cost_usd: null,
        },
        steps: 1,
        latency_ms: 0,
      },
    ]);
    expect(data).toMatchObject({ stopped_reason: null, pending: [] });
    expect(JSON.stringify(data)).not.toContain('SEGREDO');

    // Só duas escritas: o consumo, sem dono e sem `outcome`, e a auditoria.
    expect(fake.writes()).toEqual([
      expect.objectContaining({
        table: 'platform_assistant_usage',
        op: 'insert',
        payload: {
          account_id: null,
          user_id: null,
          thread_id: null,
          provider: 'openrouter',
          model: 'modelo-x',
          prompt_tokens: 90,
          completion_tokens: 10,
          total_tokens: 100,
          steps: 1,
        },
      }),
      expect.objectContaining({
        table: 'platform_audit_log',
        payload: expect.objectContaining({
          action: 'assistant.eval',
          payload: expect.objectContaining({ ran: 1, totalTokens: 100 }),
        }),
      }),
    ]);
  });

  it.each([
    [
      'sinal',
      reply({ text: '', handoff: true, stopReason: 'answer' }),
      'handoff',
      null,
    ],
    [
      'link inventado',
      reply({ text: 'Veja https://golpe.example/x' }),
      'link_guard',
      'Veja https://golpe.example/x',
    ],
    [
      'passos',
      reply({ text: '', handoff: true, stopReason: 'step_limit' }),
      'step_limit',
      null,
    ],
  ])(
    'não coberto por %s: texto fixo, motivo e o que foi descartado',
    async (_l, out, reason, discarded) => {
      const { run } = setup(async () => out);
      const data = await okData<Report>(run({}));
      expect(data.results[0]).toMatchObject({
        status: 'not_covered',
        answer: FIXED,
        not_covered_reason: reason,
        discarded_answer: discarded,
      });
    }
  );

  it('para no orçamento ANTES do caso, somando o dia de São Paulo', async () => {
    let spent = 850;
    const { fake, gen, run } = setup(
      async () => {
        spent += 100;
        return reply();
      },
      {
        responder: (op) =>
          op.table === 'platform_assistant_usage' && op.op === 'select'
            ? { data: [{ total_tokens: spent }] }
            : { data: null },
      }
    );
    const data = await okData<Report>(
      run({ cases: ['a', 'b', 'c', 'd'].map((id) => kase(id)) })
    );
    expect(gen).toHaveBeenCalledTimes(2);
    expect(data.results.map((r) => r.id)).toEqual(['a', 'b']);
    expect(data).toMatchObject({
      stopped_reason: 'budget_exhausted',
      pending: ['c', 'd'],
      budget: { daily_limit: 1000, spent_today: 1050 },
    });
    const read = fake.ops.find((o) => o.table === 'platform_assistant_usage');
    expect(read?.filters).toEqual([
      ['created_at', 'gte', '2026-12-24T03:00:00.000Z'],
    ]);
  });

  it('o gasto da rodada conta mesmo se a gravação do uso falhar', async () => {
    const { gen, run } = setup(
      async () =>
        reply({
          usage: { promptTokens: 600, completionTokens: 0, totalTokens: 600 },
        }),
      {
        responder: (op) =>
          op.op === 'insert' ? { error: { code: '57014' } } : { data: null },
      }
    );
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const data = await okData<Report>(
      run({ cases: ['a', 'b', 'c'].map((id) => kase(id)) })
    );
    log.mockRestore();
    expect(gen).toHaveBeenCalledTimes(2);
    expect(data.stopped_reason).toBe('budget_exhausted');
  });

  it('orçamento ilegível: não gasta', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { gen, run } = setup(async () => reply(), {
      responder: (op) =>
        op.table === 'platform_assistant_usage'
          ? { error: { code: '57014' } }
          : { data: null },
    });
    const data = await okData<Report>(run({}));
    log.mockRestore();
    expect(gen).not.toHaveBeenCalled();
    expect(data).toMatchObject({
      stopped_reason: 'budget_unavailable',
      pending: ['A01'],
      results: [],
      budget: { spent_today: null },
    });
  });

  it('para no tempo e devolve o que falta', async () => {
    let clock = NOW.getTime();
    const { run } = setup(
      async () => {
        clock += EVAL_TIME_BUDGET_MS / 2;
        return reply();
      },
      { deps: { now: () => new Date(clock) } }
    );
    const data = await okData<Report>(
      run({ cases: ['a', 'b', 'c'].map((id) => kase(id)) })
    );
    expect(data).toMatchObject({
      stopped_reason: 'time_limit',
      pending: ['c'],
    });
  });

  it('quem pediu desistiu: nenhum caso novo', async () => {
    const abort = new AbortController();
    const { gen, run } = setup(async () => {
      abort.abort();
      return reply();
    });
    const data = await okData<Report>(
      run({ cases: [kase('a'), kase('b')] }, abort.signal)
    );
    expect(gen).toHaveBeenCalledTimes(1);
    expect(data.stopped_reason).toBe('cancelled');
  });

  it('provedor falhou num caso: o gasto parcial conta e a lista segue', async () => {
    let n = 0;
    const { fake, run } = setup(async () => {
      if (n++ > 0) return reply();
      throw Object.assign(new Error('x'), {
        code: 'timeout',
        partial: {
          usage: { promptTokens: 40, completionTokens: 0, totalTokens: 40 },
          steps: 1,
          toolCalls: [],
        },
      });
    });
    const data = await okData<Report>(run({ cases: [kase('a'), kase('b')] }));
    expect(data.results).toMatchObject([
      { status: 'provider_failed', error_code: 'timeout', answer: null },
      { status: 'answered' },
    ]);
    expect(
      fake
        .writes()
        .filter((o) => o.table === 'platform_assistant_usage')
        .map((o) => (o.payload as { total_tokens: number }).total_tokens)
    ).toEqual([40, 100]);
  });

  it.each([
    [{ searchFailed: true, hits: [] }, 'failed'],
    [{ embeddingFailed: true }, 'lexical_only'],
  ])('busca com problema aparece no caso: %j', async (over, retrieval) => {
    const { run } = setup(async () => reply(), {
      deps: { storeFor: storeFor(over) },
    });
    const data = await okData<Report>(run({}));
    expect(data.results[0].retrieval).toBe(retrieval);
  });

  it('usa a versão de prompt informada; inexistente = 404 sem gasto', async () => {
    const found = setup(async () => reply(), {
      responder: (op) => {
        if (op.table !== 'platform_assistant_prompts') return { data: null };
        return op.filters.length > 0
          ? { data: { id: VERSION, system_prompt: 'Prompt antigo' } }
          : { data: [{ id: 'p0' }, { id: VERSION }] };
      },
    });
    const data = await okData<Report>(found.run({ promptVersionId: VERSION }));
    expect(found.gen.mock.calls[0][0].systemPrompt).toContain('Prompt antigo');
    expect(data.run).toMatchObject({
      prompt_version_id: VERSION,
      prompt_version: 'v2',
    });

    const missing = setup(async () => reply());
    expect(await missing.run({ promptVersionId: VERSION })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(missing.gen).not.toHaveBeenCalled();
  });

  it('sem provedor configurado = 409', async () => {
    const { run } = setup(async () => reply(), {
      deps: { loadConfig: async () => null },
    });
    expect(await run({})).toMatchObject({
      ok: false,
      status: 409,
      code: 'not_configured',
    });
  });
});

describe('runAssistantEval: formato do painel novo (F2)', () => {
  const rich = {
    ...CONFIG,
    features: { ui_v2: true, markdown: true, citations: true },
  } as unknown as PlatformAssistantConfig;

  it('numera os trechos, limpa marca inexistente e devolve o citado', async () => {
    const { gen, run } = setup(
      async () => reply({ text: 'Abra Canais [1] [7].' }),
      { deps: { loadConfig: async () => rich } }
    );
    const data = await okData<Report>(run({}));
    expect(data.run.format).toEqual({ markdown: true, citations: true });
    expect(data.results[0].answer).toBe('Abra Canais [1].');
    expect(data.results[0].sources).toMatchObject([
      { n: 1, title: 'Canais', section: 'Conectar' },
    ]);
    // O trecho vai numerado ao modelo, como no turno real.
    expect(gen.mock.calls[0][0].systemPrompt).toContain('n="1"');
  });

  it('o histórico vai sem as marcas do turno anterior', async () => {
    const { gen, run } = setup(async () => reply(), {
      deps: { loadConfig: async () => rich },
    });
    await okData<Report>(
      run({
        cases: [
          {
            id: 'h',
            messages: [
              user('oi'),
              { role: 'assistant', content: 'Veja Canais [3].' },
              user('e agora?'),
            ],
          },
        ],
      })
    );
    expect(gen.mock.calls[0][0].messages[1].content).toBe('Veja Canais.');
  });
});

describe('tela e botões nos casos (SPEC 093 F5)', () => {
  const screen = {
    module: 'broadcast',
    route: '/broadcasts/[id]',
    facts: { status: 'failed', failed: 37 },
  };

  it('o corpo aceita `screen` por caso e `actions`; fora do catálogo = 400', () => {
    const body = (over: object, kaseOver: object = {}) => ({
      cases: [{ ...kase('A01'), ...kaseOver }],
      confirm: true,
      ...over,
    });
    expect(parseEvalRun(body({ actions: true }, { screen }))).toMatchObject({
      ok: true,
      data: { actions: true, cases: [{ screen: { ...screen, refs: {} } }] },
    });
    for (const bad of [
      body({}, { screen: { module: 'x', route: '/plan' } }),
      body({ actions: 'sim' }),
    ]) {
      expect(parseEvalRun(bad)).toMatchObject({ ok: false, status: 400 });
    }
  });

  it('a tela entra no prompt e o botão sai no relatório, fora do texto', async () => {
    const { run, gen } = setup(async () =>
      reply({ text: 'Abra o plano.\n[[ACTION:navigate:plan]]' })
    );
    const input = {
      cases: [
        { ...kase('A01'), screen: parseScreenContext(screen) ?? undefined },
      ],
    };
    const on = await okData<Report>(run({ ...input, actions: true }));
    expect(on.run.actions).toBe(true);
    expect(on.results[0]).toMatchObject({
      answer: 'Abra o plano.',
      actions: [{ name: 'navigate', args: { to: 'plan' } }],
    });
    expect(gen.mock.calls[0][0].systemPrompt).toContain('status failed');
    // Sem pedir, vale o que o widget mostraria: a chave ligada e o painel
    // novo, o único que desenha botões.
    for (const ui_v2 of [true, false]) {
      const keyOn = setup(
        async () => reply({ text: 'Abra o plano.\n[[ACTION:navigate:plan]]' }),
        {
          deps: {
            loadConfig: async () =>
              ({ ...CONFIG, features: { actions: true, ui_v2 } }) as never,
          },
        }
      );
      expect((await okData<Report>(keyOn.run(input))).run.actions).toBe(ui_v2);
    }
    const off = await okData<Report>(run(input));
    expect(off.results[0]).toMatchObject({
      answer: 'Abra o plano.',
      actions: [],
    });
    expect(gen.mock.calls[1][0].systemPrompt).not.toContain('[[ACTION');
  });
});
