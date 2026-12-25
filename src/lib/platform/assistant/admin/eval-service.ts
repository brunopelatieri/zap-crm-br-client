// ============================================================
// Avaliador do console (SPEC 093 E-20, §5.11): roda o turno real para uma
// lista de casos e devolve o que o usuário veria, com o que o turno usou. O
// julgamento das respostas continua fora do produto.
//
// Igual ao turno do widget (`turn.ts`): máscara da pergunta e do histórico,
// composição, recuperação, `search_knowledge`, limites do laço, raciocínio
// desligado, `judgeReply` (sinal, passos, texto vazio, trava de links) e
// máscara da resposta. O formato (Markdown e citações) é o do painel novo,
// conforme as chaves em vigor (`resolveOutputFormat`).
//
// Diferente, de propósito:
//   * sem fio, sem mensagem, sem escalada e sem `claim`: não gasta quota de
//     conta nem o teto diário de ninguém;
//   * diagnósticos DESLIGADOS (A-8): não há sessão de cliente. O contexto
//     das ferramentas leva um cliente de banco que lança em qualquer uso, para
//     o `service_role` nunca chegar a um diagnóstico;
//   * vale com o Assistente desligado: mede-se antes de ligar.
//
// Gasto: uma linha por caso em `platform_assistant_usage`, sem conta, usuário,
// fio nem telemetria (`outcome` nulo). Conta no orçamento diário como
// qualquer turno, e a aba Qualidade, que só lê linhas com `outcome`, não a vê.
// A rodada que gastou deixa uma linha na auditoria, só com contagens.
//
// Um caso por vez, com o orçamento conferido ANTES de cada um. A lista pode
// não caber no tempo da requisição: `EVAL_TIME_BUDGET_MS` depois do início
// nenhum caso novo começa, e os que sobraram voltam em `pending` para o
// chamador reenviar.
// ============================================================

import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import { generateReply as defaultGenerateReply } from '@/lib/ai/generate';
import {
  normalizePlanCode,
  PLATFORM_KB_CHUNKS_TABLE,
  platformKnowledgeStore,
} from '@/lib/ai/platform-store';
import { stripControl } from '@/lib/ai/tools/input';
import type { ToolContext } from '@/lib/ai/tools/types';
import {
  partialOf,
  type AiProvider,
  type AiUsage,
  type ChatMessage,
  type GenerateResult,
  type KnowledgeHitOrigin,
  type KnowledgeSource,
} from '@/lib/ai/types';
import { isUuid } from '@/lib/api/uuid';
import { writePlatformAudit } from '@/lib/platform/audit';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import {
  createCitationRegistry,
  stripCitationMarks,
  type AssistantSource,
} from '../citations';
import { composePlatformTurn, type PlatformStoreFactory } from '../compose';
import {
  loadPlatformAssistantConfig,
  toAgentConfig,
  type PlatformAssistantConfig,
} from '../config';
import {
  ASSISTANT_HISTORY_MESSAGES,
  PLATFORM_TURN_MAX_STEPS,
  PLATFORM_TURN_MAX_TOOL_CALLS,
} from '../limits';
import { maskAssistantText } from '../mask';
import {
  resolveOutputFormat,
  type AssistantOutputFormat,
} from '../output-format';
import { loadPromptVersionId } from '../prompt-version';
import { logAssistantUsage } from '../quota';
import {
  readProposedActions,
  stripActionMarkers,
  type AssistantAction,
} from '../screen/actions';
import { IMPLEMENTED_ASSISTANT_FEATURES } from '../features';
import { parseScreenContext, type ScreenContext } from '../screen/catalog';
import { knownToolName, type NotCoveredReason } from '../telemetry';
import { MAX_MESSAGES_PER_THREAD } from '../thread-store';
import { buildPlatformTools } from '../tools';
import { ASSISTANT_MESSAGE_MAX, judgeReply } from '../turn';
import { isPlainObject, type AssistantAdminCtx } from './context';
import { loadPromptVersionLabels } from './prompt-labels';
import { PROMPT_VERSIONS_TABLE } from './prompt-service';
import { saoPauloDay, saoPauloMidnight, USAGE_TABLE } from './usage-service';

export const EVAL_MAX_CASES = 50;
export const EVAL_CASE_ID_MAX = 64;
/** Resposta anterior do assistente no histórico de um caso. */
export const EVAL_ASSISTANT_MESSAGE_MAX = 8000;
/**
 * Depois disto nenhum caso novo começa. O que já começou leva no pior caso
 * uns 90 s (embedding e o prazo do laço), dentro do `maxDuration` da rota.
 */
export const EVAL_TIME_BUDGET_MS = 120_000;
/**
 * Plano da conta simulada quando o corpo não diz: o mesmo do banco de medição
 * (`ferramentas/medir/lib.mjs`). Decide os documentos visíveis (`audience`) e
 * vai no contexto do prompt, como num turno real.
 */
export const EVAL_DEFAULT_PLAN_CODE = 'professional';
/** Papel da pessoa simulada. */
const EVAL_ROLE = 'owner';

export interface EvalCase {
  id: string;
  /** Histórico e, por último, a pergunta. */
  messages: ChatMessage[];
  /** A tela simulada (SPEC 093 E-11). Vale mesmo com a chave desligada. */
  screen?: ScreenContext;
}

export interface EvalRunInput {
  cases: EvalCase[];
  promptVersionId: string | null;
  planCode: string;
  /** Oferecer botões; ausente = como o painel publicado. */
  actions?: boolean;
}

const RUN_FIELDS = [
  'cases',
  'confirm',
  'prompt_version_id',
  'plan_code',
  'actions',
];
const CASE_FIELDS = ['id', 'messages', 'screen'];

function parseCase(raw: unknown, index: number): ConsoleResult<EvalCase> {
  const at = `'cases[${index}]'`;
  const bad = (what: string) => fail(400, 'bad_request', `${at} ${what}`);
  if (!isPlainObject(raw)) return bad('must be an object');
  for (const key of Object.keys(raw)) {
    if (!CASE_FIELDS.includes(key)) {
      return bad(`has an unknown field '${key}'`);
    }
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id || id.length > EVAL_CASE_ID_MAX) {
    return bad(`needs an 'id' of 1 to ${EVAL_CASE_ID_MAX} characters`);
  }
  const list = raw.messages;
  if (
    !Array.isArray(list) ||
    list.length === 0 ||
    list.length > MAX_MESSAGES_PER_THREAD
  ) {
    return bad(`needs 1 to ${MAX_MESSAGES_PER_THREAD} 'messages'`);
  }
  const messages: ChatMessage[] = [];
  for (const m of list as unknown[]) {
    if (
      !isPlainObject(m) ||
      (m.role !== 'user' && m.role !== 'assistant') ||
      typeof m.content !== 'string'
    ) {
      return bad(
        "messages must be { role: 'user' | 'assistant', content: string }"
      );
    }
    const content = stripControl(m.content).trim();
    const max =
      m.role === 'user' ? ASSISTANT_MESSAGE_MAX : EVAL_ASSISTANT_MESSAGE_MAX;
    if (!content || content.length > max) {
      return bad(`has a ${m.role} message outside 1 to ${max} characters`);
    }
    messages.push({ role: m.role, content });
  }
  if (messages[messages.length - 1].role !== 'user') {
    return bad("must end with a 'user' message");
  }
  // No widget a tela inválida some calada; numa medição ela tem de aparecer.
  let screen: ScreenContext | undefined;
  if (raw.screen !== undefined && raw.screen !== null) {
    screen = parseScreenContext(raw.screen) ?? undefined;
    if (!screen) return bad("has a 'screen' outside the catalog");
  }
  return { ok: true, data: { id, messages, ...(screen ? { screen } : {}) } };
}

/** Corpo do `POST …/eval/run`. */
export function parseEvalRun(body: unknown): ConsoleResult<EvalRunInput> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (!RUN_FIELDS.includes(key)) {
      return fail(400, 'bad_request', `'${key}' is not a known field`);
    }
  }
  if (body.confirm !== true) {
    return fail(
      400,
      'confirmation_required',
      "This run spends the platform's daily token budget: send 'confirm': true"
    );
  }
  if (
    !Array.isArray(body.cases) ||
    body.cases.length === 0 ||
    body.cases.length > EVAL_MAX_CASES
  ) {
    return fail(
      400,
      'bad_request',
      `'cases' must be a list of 1 to ${EVAL_MAX_CASES} items`
    );
  }
  const cases: EvalCase[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of (body.cases as unknown[]).entries()) {
    const parsed = parseCase(raw, i);
    if (!parsed.ok) return parsed;
    if (ids.has(parsed.data.id)) {
      return fail(400, 'bad_request', `'cases[${i}]' repeats an 'id'`);
    }
    ids.add(parsed.data.id);
    cases.push(parsed.data);
  }
  const versionId = body.prompt_version_id ?? null;
  if (versionId !== null && !isUuid(versionId)) {
    return fail(400, 'bad_request', "'prompt_version_id' must be a UUID");
  }
  let planCode = EVAL_DEFAULT_PLAN_CODE;
  if (body.plan_code !== undefined && body.plan_code !== null) {
    const code =
      typeof body.plan_code === 'string'
        ? normalizePlanCode(body.plan_code)
        : null;
    if (!code) {
      return fail(
        400,
        'invalid_plan_code',
        "'plan_code' is not a valid plan code"
      );
    }
    planCode = code;
  }
  const actions = body.actions;
  if (actions !== undefined && typeof actions !== 'boolean') {
    return fail(400, 'bad_request', "'actions' must be a boolean");
  }
  return {
    ok: true,
    data: {
      cases,
      promptVersionId: versionId,
      planCode,
      ...(actions === undefined ? {} : { actions }),
    },
  };
}

export interface EvalChunk {
  document_id: string | null;
  chunk_id: string;
  title: string | null;
  /** Seção, sem o título do documento na frente. */
  section: string | null;
  score: number;
  origin: KnowledgeHitOrigin | null;
  distance: number | null;
  /** `prompt`: entrou com a pergunta; `tool`: veio de uma busca do modelo. */
  via: 'prompt' | 'tool';
}

export interface EvalCaseResult {
  id: string;
  status: 'answered' | 'not_covered' | 'provider_failed';
  /** O que o usuário veria (mascarado; o texto fixo em `not_covered`). */
  answer: string | null;
  /** Só em `not_covered`: por que a resposta não valeu. */
  not_covered_reason: NotCoveredReason | null;
  /** Só em `not_covered`: o texto do modelo que foi descartado, mascarado. */
  discarded_answer: string | null;
  /** Só em `provider_failed`: código estável do erro. */
  error_code: string | null;
  /** Com a chave `citations`: os trechos que a resposta citou, por número. */
  sources: AssistantSource[];
  /** Os botões que a pessoa veria. */
  actions: AssistantAction[];
  /**
   * A busca que abre o turno: `lexical_only` = o embedding falhou; `failed` =
   * a busca não rodou, e a nota deste caso não vale.
   */
  retrieval: 'ok' | 'lexical_only' | 'failed';
  chunks: EvalChunk[];
  tools: { name: string; status: string; duration_ms: number }[];
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost_usd: number | null;
  } | null;
  steps: number;
  latency_ms: number;
}

/** Por que a lista não foi até o fim. */
export type EvalStopReason =
  'budget_exhausted' | 'budget_unavailable' | 'time_limit' | 'cancelled';

export interface EvalRunReport {
  run: {
    provider: AiProvider;
    model: string;
    /** null = o texto em vigor não bate com nenhuma versão gravada. */
    prompt_version_id: string | null;
    /** Rótulo da aba Qualidade: `v4`. */
    prompt_version: string | null;
    plan_code: string;
    locale: string;
    /** Formato que o painel novo receberia com as chaves em vigor. */
    format: AssistantOutputFormat;
    /** Botões oferecidos ao modelo nesta rodada. */
    actions: boolean;
  };
  results: EvalCaseResult[];
  stopped_reason: EvalStopReason | null;
  /** Casos não executados, na ordem recebida: reenviar. */
  pending: string[];
  /** `spent_today` = tokens de hoje ao fim da rodada; null = não lido. */
  budget: { daily_limit: number; spent_today: number | null };
}

export interface EvalDeps {
  generate?: typeof defaultGenerateReply;
  storeFor?: PlatformStoreFactory;
  loadConfig?: () => Promise<PlatformAssistantConfig | null>;
  now?: () => Date;
}

const PAGE = 1000;

/**
 * Tokens de hoje (America/Sao_Paulo) da plataforma inteira: a mesma soma do
 * `claim_platform_assistant_message` (118). Do mais antigo ao mais novo, para
 * uma linha gravada no meio da leitura não deslocar a página. Lança se o
 * banco falhar.
 */
async function tokensSpentToday(
  db: Pick<SupabaseClient, 'from'>,
  now: Date
): Promise<number> {
  const since = saoPauloMidnight(saoPauloDay(now)).toISOString();
  let total = 0;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from(USAGE_TABLE)
      .select('total_tokens')
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw error;
    const rows = (data ?? []) as { total_tokens: number | null }[];
    for (const r of rows) total += Number(r.total_tokens ?? 0);
    if (rows.length < PAGE) return total;
  }
}

/** Não existe conta nesta sessão: qualquer leitura "da conta" é um defeito. */
const NO_ACCOUNT_DB = new Proxy({} as SupabaseClient, {
  get() {
    throw new Error('the evaluator has no customer session');
  },
});

function toUsage(u: AiUsage | null | undefined): EvalCaseResult['usage'] {
  return u
    ? {
        prompt_tokens: u.promptTokens,
        completion_tokens: u.completionTokens,
        total_tokens: u.totalTokens,
        cost_usd: u.costUsd ?? null,
      }
    : null;
}

function toTools(calls: GenerateResult['toolCalls']): EvalCaseResult['tools'] {
  return (calls ?? []).map((c) => ({
    name: knownToolName(c.name),
    status: c.status,
    duration_ms: Math.max(0, Math.round(c.durationMs)),
  }));
}

/** `heading` grava "Documento › Seção"; aqui só a seção. */
function sectionOf(
  title: string | null,
  heading: string | null
): string | null {
  const path = heading?.trim() ?? '';
  const doc = title?.trim() ?? '';
  if (!path || path === doc) return null;
  const prefix = `${doc} › `;
  return doc && path.startsWith(prefix) ? path.slice(prefix.length) : path;
}

/** Os trechos do prompt e das buscas, sem repetição, com a seção de cada um. */
async function describeChunks(
  db: Pick<SupabaseClient, 'from'>,
  fromPrompt: readonly KnowledgeSource[],
  fromTools: readonly KnowledgeSource[]
): Promise<EvalChunk[]> {
  const chunks = new Map<string, EvalChunk>();
  const add = (list: readonly KnowledgeSource[], via: EvalChunk['via']) => {
    for (const h of list) {
      if (chunks.has(h.chunkId)) continue;
      chunks.set(h.chunkId, {
        document_id: h.documentId,
        chunk_id: h.chunkId,
        title: h.title,
        section: null,
        score: h.score,
        origin: h.origin ?? null,
        distance: h.distance ?? null,
        via,
      });
    }
  };
  add(fromPrompt, 'prompt');
  add(fromTools, 'tool');
  if (chunks.size === 0) return [];
  // Só rótulo: sem ele o caso continua valendo.
  const { data } = await db
    .from(PLATFORM_KB_CHUNKS_TABLE)
    .select('id, heading')
    .in('id', [...chunks.keys()]);
  for (const r of (data ?? []) as { id: string; heading: string | null }[]) {
    const chunk = chunks.get(r.id);
    if (chunk) chunk.section = sectionOf(chunk.title, r.heading);
  }
  return [...chunks.values()];
}

async function runCase(
  ctx: AssistantAdminCtx,
  item: EvalCase,
  env: {
    config: PlatformAssistantConfig;
    planCode: string;
    locale: string;
    notCoveredText: string;
    actions: boolean;
  },
  deps: EvalDeps
): Promise<EvalCaseResult> {
  const { config, planCode, locale } = env;
  const now = deps.now ?? (() => new Date());
  const startedAt = now().getTime();
  const { db } = ctx;

  // Um registro por caso: os números das citações são de cada turno.
  const format = resolveOutputFormat(config.features, true);
  const citations = format.citations ? createCitationRegistry() : null;

  // O widget manda a pergunta e as últimas mensagens gravadas, mascaradas e,
  // nas respostas, sem as marcas de citação de outro turno.
  const messages = item.messages
    .slice(-(ASSISTANT_HISTORY_MESSAGES + 1))
    .map((m) => ({
      role: m.role,
      content: maskAssistantText(
        m.role === 'assistant' ? stripCitationMarks(m.content) : m.content
      ),
    }));

  // `composePlatformTurn` segue em frente quando a busca falha. Numa medição
  // isso tem de aparecer.
  let retrieval: EvalCaseResult['retrieval'] = 'failed';
  const store = (deps.storeFor ?? platformKnowledgeStore)(db);
  const composed = await composePlatformTurn({
    messages,
    context: { planCode, role: EVAL_ROLE, locale },
    ownerPrompt: config.systemPrompt,
    store: {
      ...store,
      search: async (...args) => {
        const found = await store.search(...args);
        retrieval = found.searchFailed
          ? 'failed'
          : found.embeddingFailed
            ? 'lexical_only'
            : 'ok';
        return found;
      },
    },
    embeddingsTarget: config.embeddingsTarget,
    toolsEnabled: true,
    markdown: format.markdown,
    citations,
    // Sem sessão de cliente não há diagnóstico: nem registro nem apelido.
    screen: item.screen ? { context: item.screen, itemTool: null } : null,
    actions: env.actions ? { records: false } : null,
  });

  const agentConfig = toAgentConfig(config);
  agentConfig.providerOptions = {
    ...agentConfig.providerOptions,
    disableReasoning: true,
  };
  const toolContext: ToolContext = {
    db: NO_ACCOUNT_DB,
    accountId: '',
    conversationId: null,
    contactId: null,
    mode: 'draft',
    dryRun: true,
    toolsConfig: {},
    aiConfig: { embeddingsTarget: config.embeddingsTarget },
    turnId: randomUUID(),
    turnState: {},
  };
  const logUsage = (usage: AiUsage | null, steps: number) =>
    // Sem `telemetry`: `outcome` nulo mantém o avaliador fora da Qualidade.
    logAssistantUsage(db, {
      accountId: null,
      userId: null,
      threadId: null,
      provider: config.provider,
      model: config.model,
      usage,
      steps,
    });

  let result: GenerateResult;
  try {
    result = await (deps.generate ?? defaultGenerateReply)({
      config: agentConfig,
      systemPrompt: composed.systemPrompt,
      fallbackSystemPrompt: composed.fallbackSystemPrompt,
      messages,
      tools: buildPlatformTools({
        admin: db,
        planCode,
        embeddingsTarget: config.embeddingsTarget,
        enabledDiagnostics: [],
        citations,
      }),
      toolContext,
      limits: {
        maxSteps: PLATFORM_TURN_MAX_STEPS,
        maxCallsPerTurn: PLATFORM_TURN_MAX_TOOL_CALLS,
      },
    });
  } catch (err) {
    const partial = partialOf(err);
    const steps = partial?.steps ?? 0;
    await logUsage(partial?.usage ?? null, steps);
    return {
      id: item.id,
      status: 'provider_failed',
      answer: null,
      not_covered_reason: null,
      discarded_answer: null,
      error_code: (err as { code?: string } | null)?.code ?? 'unknown',
      sources: [],
      actions: [],
      retrieval,
      chunks: await describeChunks(db, composed.hits, []),
      tools: toTools(partial?.toolCalls),
      usage: toUsage(partial?.usage),
      steps,
      latency_ms: now().getTime() - startedAt,
    };
  }
  const latencyMs = now().getTime() - startedAt;
  const steps = result.steps ?? 1;
  await logUsage(result.usage, steps);

  // Como o `withoutMarkers` do turno: o que não é texto da resposta sai
  // antes das travas.
  const unmarked = stripActionMarkers(result.text);
  const text = (citations ? citations.clean(unmarked) : unmarked).trim();
  const verdict = judgeReply(
    { ...result, text },
    {
      systemPrompt: composed.systemPrompt,
      userMessages: messages
        .filter((m) => m.role === 'user')
        .map((m) => m.content),
    }
  );
  const reason = 'reason' in verdict ? verdict.reason : null;
  const answer =
    'reason' in verdict ? env.notCoveredText : maskAssistantText(verdict.text);
  return {
    id: item.id,
    status: reason ? 'not_covered' : 'answered',
    answer,
    not_covered_reason: reason,
    discarded_answer:
      reason && result.text.trim() ? maskAssistantText(result.text) : null,
    error_code: null,
    sources: reason ? [] : (citations?.citedIn(answer) ?? []),
    actions:
      reason || !env.actions
        ? []
        : readProposedActions(result.text, {
            screen: item.screen ?? null,
            records: null,
          }),
    retrieval,
    chunks: await describeChunks(db, composed.hits, result.toolSources ?? []),
    tools: toTools(result.toolCalls),
    usage: toUsage(result.usage),
    steps,
    latency_ms: latencyMs,
  };
}

const LOAD_FAILED = () =>
  fail(500, 'internal_error', 'Failed to load the configuration');

/**
 * Roda os casos, um por vez. Para no orçamento, no tempo ou quando quem
 * pediu desiste (`signal`), e sempre devolve o que já fez.
 */
export async function runAssistantEval(
  ctx: AssistantAdminCtx,
  input: EvalRunInput,
  opts: { locale: string; notCoveredText: string; signal?: AbortSignal },
  deps: EvalDeps = {}
): Promise<ConsoleResult<EvalRunReport>> {
  const now = deps.now ?? (() => new Date());
  const startedAt = now().getTime();

  let config: PlatformAssistantConfig | null;
  let versionId: string | null;
  let versionLabel: string | null;
  try {
    config = await (
      deps.loadConfig ??
      (() => loadPlatformAssistantConfig(ctx.db, { requireActive: false }))
    )();
    if (!config) {
      return fail(
        409,
        'not_configured',
        'The assistant has no provider, model and key yet'
      );
    }
    if (input.promptVersionId) {
      const { data, error } = await ctx.db
        .from(PROMPT_VERSIONS_TABLE)
        .select('id, system_prompt')
        .eq('id', input.promptVersionId)
        .maybeSingle();
      if (error) return LOAD_FAILED();
      if (!data) return fail(404, 'not_found', 'Prompt version not found');
      const row = data as { id: string; system_prompt: string };
      versionId = row.id;
      config = { ...config, systemPrompt: row.system_prompt };
    } else {
      versionId = await loadPromptVersionId(ctx.db, config.systemPrompt);
    }
    versionLabel = versionId
      ? ((await loadPromptVersionLabels(ctx)).get(versionId) ?? null)
      : null;
  } catch (err) {
    console.error(
      '[platform assistant] eval not started:',
      (err as { code?: string } | null)?.code ?? 'unknown'
    );
    return LOAD_FAILED();
  }

  const env = {
    config,
    planCode: input.planCode,
    locale: opts.locale,
    notCoveredText: opts.notCoveredText,
    // A chave pode estar em `on` antes de haver painel que desenhe botões:
    // até lá, só mede com eles quem pede.
    actions:
      input.actions ??
      (config.features.actions &&
        IMPLEMENTED_ASSISTANT_FEATURES.includes('actions')),
  };
  const results: EvalCaseResult[] = [];
  let stopped: EvalStopReason | null = null;
  let spent: number | null = null;
  let spentAtStart = 0;
  let spentHere = 0;

  for (const item of input.cases) {
    if (opts.signal?.aborted) {
      stopped = 'cancelled';
      break;
    }
    if (now().getTime() - startedAt >= EVAL_TIME_BUDGET_MS) {
      stopped = 'time_limit';
      break;
    }
    try {
      const inDb = await tokensSpentToday(ctx.db, now());
      if (spent === null) spentAtStart = inDb;
      // A gravação do uso é melhor esforço: o que esta rodada gastou conta
      // mesmo que a linha não tenha entrado.
      spent = Math.max(inDb, spentAtStart + spentHere);
    } catch (err) {
      // Sem saber o gasto, não gasta (fecha).
      console.error(
        '[platform assistant] eval budget not read:',
        (err as { code?: string } | null)?.code ?? 'unknown'
      );
      stopped = 'budget_unavailable';
      break;
    }
    if (spent >= config.dailyTokenBudget) {
      stopped = 'budget_exhausted';
      break;
    }
    const result = await runCase(ctx, item, env, deps);
    spentHere += result.usage?.total_tokens ?? 0;
    results.push(result);
  }

  if (results.length > 0) {
    await writePlatformAudit(ctx.db, {
      actor: ctx.actor,
      action: 'assistant.eval',
      payload: {
        cases: input.cases.length,
        ran: results.length,
        stopped,
        totalTokens: spentHere,
        model: config.model,
        promptVersionId: versionId,
      },
    });
  }

  return {
    ok: true,
    data: {
      run: {
        provider: config.provider,
        model: config.model,
        prompt_version_id: versionId,
        prompt_version: versionLabel,
        plan_code: input.planCode,
        locale: opts.locale,
        format: resolveOutputFormat(config.features, true),
        actions: env.actions,
      },
      results,
      stopped_reason: stopped,
      pending: input.cases.slice(results.length).map((c) => c.id),
      budget: {
        daily_limit: config.dailyTokenBudget,
        spent_today:
          spent === null ? null : Math.max(spent, spentAtStart + spentHere),
      },
    },
  };
}
