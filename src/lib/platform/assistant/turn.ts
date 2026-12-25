// ============================================================
// Um turno do assistente da plataforma (SPEC 091 F3).
//
// Ordem, e a primeira que recusa decide. NADA é gravado antes do provedor
// responder (a pergunta fica no navegador para tentar de novo):
//
//   1. fio (quando veio): do dono (conta E usuário da sessão), senão 404; com
//      40 mensagens, 409;
//   2. claim (F1): 10/min, 40/dia, orçamento, quota mensal — atômico no
//      banco. O período do mês é guardado AQUI, para devolver a vaga certa;
//   3. configuração da plataforma (chave só no servidor);
//   4. pergunta e histórico MASCARADOS — é isso que vai ao provedor e é
//      isso que se grava;
//   5. prompt + ferramentas (busca sempre; diagnósticos ligados, com o
//      cliente da SESSÃO e a conta da sessão no contexto);
//   6. provedor com raciocínio desligado. Falha: devolve a quota mensal e
//      grava o uso parcial (o orçamento e o teto diário contam o que foi
//      gasto — decisão 8 do controle); 502;
//   7. "não coberto" (`[[HANDOFF]]`, passos esgotados, link que não veio do
//      prompt nem da pessoa — `link-guard.ts` —, texto vazio): a resposta vira
//      o texto fixo do widget e o fio é escalado;
//   8. UMA RPC grava fio, pergunta, resposta e uso. Falha: devolve a quota,
//      grava o uso solto (sem fio); 500 (ou 404/409 que a RPC decidiu).
// ============================================================

import { randomUUID } from 'node:crypto';

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  generateReply as defaultGenerateReply,
  providerStreams,
} from '@/lib/ai/generate';
import { platformKnowledgeStore } from '@/lib/ai/platform-store';
import type { ToolContext } from '@/lib/ai/tools/types';
import {
  partialOf,
  type ChatMessage,
  type GenerateResult,
} from '@/lib/ai/types';

import {
  createCitationRegistry,
  MAX_TITLE_SOURCES,
  stripCitationMarks,
  type AssistantSource,
} from './citations';
import { composePlatformTurn, type PlatformStoreFactory } from './compose';
import {
  loadPlatformAssistantConfig,
  toAgentConfig,
  type PlatformAssistantConfig,
} from './config';
import { escalateThread, type EscalateResult } from './escalate';
import {
  ASSISTANT_STREAM_MIN_FIRST_CHARS,
  PLATFORM_TURN_MAX_STEPS,
  PLATFORM_TURN_MAX_TOOL_CALLS,
} from './limits';
import { guardAssistantLinks } from './link-guard';
import { buildThreadTitle, maskAssistantText } from './mask';
import { resolveOutputFormat } from './output-format';
import { loadPromptVersionId } from './prompt-version';
import {
  assistantPeriodKey,
  claimAssistantMessage,
  logAssistantUsage,
  releaseAssistantMessage,
  type AssistantClaim,
} from './quota';
import type { AssistantContext } from './session';
import {
  readProposedActions,
  stripActionMarkers,
  type AssistantAction,
} from './screen/actions';
import { parseScreenContext } from './screen/catalog';
import { createRecordRegistry } from './screen/records';
import { assistantFinalizer, createStreamGate } from './stream-gate';
import type { AssistantStreamEvent } from './stream-protocol';
import {
  buildTurnTelemetry,
  knownToolName,
  type NotCoveredReason,
  type TurnTelemetryInput,
} from './telemetry';
import {
  MAX_MESSAGES_PER_THREAD,
  countMessages,
  getThread,
  loadHistory,
  recordTurn,
  type RecordTurnArgs,
  type RecordTurnResult,
} from './thread-store';
import {
  buildPlatformTools,
  loadEnabledDiagnostics,
  RECORD_DIAGNOSTICS,
  SCREEN_DIAGNOSTIC,
} from './tools';
import type { PlatformDiagnosticTool } from './diagnostic-tools';

/** Tamanho máximo da pergunta (caracteres). */
export const ASSISTANT_MESSAGE_MAX = 2000;

export interface PlatformTurnInput {
  ctx: AssistantContext;
  threadId: string | null;
  /** Texto do usuário, já validado (1–2.000). */
  message: string;
  /** Idioma da interface (cookie). */
  locale: string;
  /** Resposta fixa (i18n) quando a base não cobre: o fio vai ao suporte. */
  notCoveredText: string;
  /**
   * SPEC 093 E-4/E-5: quem pediu stream recebe aqui `start`, `status`, `text`
   * e `reset`. Só é chamado com a chave `streaming` ligada e um provedor que
   * escreve em fragmentos; sem nenhum evento, vale só o desfecho devolvido
   * (as recusas de sempre). `done` e `error` são de quem abriu o stream.
   *
   * Presente também quer dizer que o cliente é o painel novo: só ele recebe
   * Markdown e citações (`output-format.ts`).
   */
  onEvent?: (event: AssistantStreamEvent) => void;
  /**
   * SPEC 093 E-11: `screen` do corpo, CRU. Só é olhado com a chave
   * `screen_context` ligada, e o que não estiver no catálogo some.
   */
  screen?: unknown;
  /**
   * SPEC 093 E-12: o cliente desenha botões. Sem isso (o painel de antes da
   * F5, uma aba velha) nenhuma ação é oferecida ao modelo, ainda que a chave
   * `actions` esteja ligada: ele anunciaria um botão que não aparece.
   */
  acceptsActions?: boolean;
}

export type PlatformTurnOutcome =
  | {
      status: 'ok';
      threadId: string;
      message: {
        id: string;
        role: 'assistant';
        content: string;
        sources: AssistantSource[];
        actions: AssistantAction[];
      };
      escalated: boolean;
      quota: { used: number | null; limit: number | null };
      /** Só com stream: algum texto mostrado sumiu ou foi trocado. */
      replaced?: boolean;
    }
  | { status: 'not_found' }
  | { status: 'thread_full' }
  | {
      status: 'limited';
      code:
        | 'rate_limited'
        | 'user_daily_limit'
        | 'account_budget_exhausted'
        | 'budget_exhausted'
        | 'quota_exceeded';
      retryAfterSeconds?: number;
      used: number | null;
      limit: number | null;
    }
  | { status: 'unavailable' }
  | { status: 'provider_failed' }
  | { status: 'error' };

export interface TurnDeps {
  /** Service role: tabelas do assistente e RPCs (nunca nos diagnósticos). */
  admin: SupabaseClient;
  now?: () => Date;
  claim?: (input: {
    accountId: string;
    userId: string;
  }) => Promise<AssistantClaim>;
  release?: (input: {
    accountId: string;
    periodKey: string;
  }) => Promise<boolean>;
  loadConfig?: () => Promise<PlatformAssistantConfig | null>;
  loadDiagnostics?: () => Promise<PlatformDiagnosticTool[]>;
  storeFor?: PlatformStoreFactory;
  generate?: typeof defaultGenerateReply;
  record?: (args: RecordTurnArgs) => Promise<RecordTurnResult>;
  escalate?: (args: {
    threadId: string;
    source: 'assistant';
    locale: string;
  }) => Promise<EscalateResult>;
}

const LIMITED = new Set([
  'rate_limited',
  'user_daily_limit',
  'account_budget_exhausted',
  'budget_exhausted',
  'quota_exceeded',
] as const);

function isLimited(
  o: string
): o is
  | 'rate_limited'
  | 'user_daily_limit'
  | 'account_budget_exhausted'
  | 'budget_exhausted'
  | 'quota_exceeded' {
  return (LIMITED as Set<string>).has(o);
}

/**
 * O texto que pode ir ao usuário (ainda sem máscara), ou o motivo de a
 * resposta não servir (o fio vai ao suporte).
 */
export function judgeReply(
  result: Pick<GenerateResult, 'text' | 'handoff' | 'stopReason'>,
  trusted: { systemPrompt: string; userMessages: readonly string[] }
): { text: string } | { reason: NotCoveredReason } {
  // Antes de `handoff`: o motor marca os dois quando os passos acabam.
  if (result.stopReason === 'step_limit') return { reason: 'step_limit' };
  if (result.handoff || result.stopReason === 'handoff') {
    return { reason: 'handoff' };
  }
  if (!result.text.trim()) return { reason: 'empty' };
  const text = guardAssistantLinks(result.text, trusted);
  return text === null ? { reason: 'link_guard' } : { text };
}

function mergeSources(
  a: { title: string }[],
  b: { title: string | null }[] | undefined
): AssistantSource[] {
  const seen = new Set(a.map((s) => s.title));
  const out: AssistantSource[] = [...a];
  for (const s of b ?? []) {
    const t = s.title?.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push({ title: t });
    }
  }
  return out.slice(0, MAX_TITLE_SOURCES);
}

export async function runPlatformTurn(
  input: PlatformTurnInput,
  deps: TurnDeps
): Promise<PlatformTurnOutcome> {
  const { ctx } = input;
  const admin = deps.admin;
  const now = deps.now ?? (() => new Date());
  const startedAt = now().getTime();
  const owner = { accountId: ctx.accountId, userId: ctx.userId };

  // 1. Fio do dono.
  if (input.threadId) {
    const thread = await getThread(admin, owner, input.threadId);
    if (!thread) return { status: 'not_found' };
    const count = await countMessages(admin, owner, thread.id);
    if (count + 2 > MAX_MESSAGES_PER_THREAD) return { status: 'thread_full' };
  }

  // 2. Claim (o período do mês é o deste instante).
  const periodKey = assistantPeriodKey(now());
  const claim = await (
    deps.claim ?? ((i) => claimAssistantMessage(i, { db: admin }))
  )(owner);
  if (claim.outcome !== 'ok') {
    if (isLimited(claim.outcome)) {
      return {
        status: 'limited',
        code: claim.outcome,
        ...(claim.retryAfterSeconds !== undefined
          ? { retryAfterSeconds: claim.retryAfterSeconds }
          : {}),
        used: claim.used,
        limit: claim.limit,
      };
    }
    if (claim.outcome === 'error') return { status: 'unavailable' };
    // not_configured, account_blocked, forbidden, feature_off: A-18.
    return { status: 'not_found' };
  }

  // Idempotente: a vaga volta no máximo uma vez por turno.
  let released = false;
  const release = async () => {
    if (released) return;
    released = true;
    await (deps.release ?? ((i) => releaseAssistantMessage(i, { db: admin })))({
      accountId: ctx.accountId,
      periodKey,
    });
  };

  try {
    return await afterClaim(input, deps, claim, release, startedAt);
  } catch (err) {
    // Qualquer exceção depois do claim devolve a vaga (decisão 8: só o que
    // o provedor gastou conta, e aqui nada foi respondido).
    await release();
    console.error(
      '[platform assistant] turn failed after claim:',
      err instanceof Error ? err.name : 'unknown'
    );
    return { status: 'error' };
  }
}

async function afterClaim(
  input: PlatformTurnInput,
  deps: TurnDeps,
  claim: AssistantClaim,
  release: () => Promise<void>,
  startedAt: number
): Promise<PlatformTurnOutcome> {
  const { ctx } = input;
  const admin = deps.admin;
  const now = deps.now ?? (() => new Date());
  const owner = { accountId: ctx.accountId, userId: ctx.userId };
  const maskOpts = { userName: ctx.userName };

  // 3. Configuração (pode ter sido desligada entre o claim e aqui).
  let config: PlatformAssistantConfig | null;
  try {
    config = await (
      deps.loadConfig ?? (() => loadPlatformAssistantConfig(admin))
    )();
  } catch (err) {
    console.error(
      '[platform assistant] config not loaded:',
      (err as { code?: string } | null)?.code ?? 'unknown'
    );
    await release();
    return { status: 'unavailable' };
  }
  if (!config) {
    await release();
    return { status: 'not_found' };
  }

  // Daqui em diante quem pediu stream recebe eventos (SPEC 093 E-7). Fora
  // destas condições, `onEvent` nunca é chamado e nada abaixo muda.
  const turnId = randomUUID();
  const emit =
    input.onEvent &&
    config.features.streaming &&
    providerStreams(config.provider)
      ? input.onEvent
      : null;
  emit?.({ type: 'start', turn_id: turnId });
  emit?.({ type: 'status', phase: 'retrieving' });

  const format = resolveOutputFormat(
    config.features,
    input.onEvent !== undefined
  );
  const citations = format.citations ? createCitationRegistry() : null;
  const screen = config.features.screen_context
    ? parseScreenContext(input.screen)
    : null;
  const offersActions =
    config.features.actions && input.acceptsActions === true;
  const records = offersActions ? createRecordRegistry(screen) : null;

  // 4. Mascarar antes de qualquer coisa sair do servidor.
  const question = maskAssistantText(input.message, maskOpts);
  const history: ChatMessage[] = input.threadId
    ? await loadHistory(admin, owner, input.threadId).catch(() => [])
    : [];
  const messages: ChatMessage[] = [
    ...history.map((m) => ({
      role: m.role,
      // Já mascarado ao gravar; mascarar de novo é idempotente.
      content: maskAssistantText(
        m.role === 'assistant' ? stripCitationMarks(m.content) : m.content,
        maskOpts
      ),
    })),
    { role: 'user', content: question },
  ];

  // Em paralelo: só a telemetria usa, e nunca lança.
  const promptVersion = loadPromptVersionId(admin, config.systemPrompt);

  // 5. Prompt e ferramentas.
  const enabled = await (
    deps.loadDiagnostics ?? (() => loadEnabledDiagnostics(admin))
  )();
  const tools = buildPlatformTools({
    admin,
    planCode: claim.planCode,
    embeddingsTarget: config.embeddingsTarget,
    enabledDiagnostics: enabled,
    citations,
    userName: ctx.userName,
    now,
    refs: screen?.refs,
    records,
  });
  // O diagnóstico que lê o registro aberto na tela, se o proprietário o ligou.
  const itemTool = screen ? SCREEN_DIAGNOSTIC[screen.module] : null;
  const composed = await composePlatformTurn({
    messages,
    context: { planCode: claim.planCode, role: ctx.role, locale: input.locale },
    ownerPrompt: config.systemPrompt,
    store: (deps.storeFor ?? platformKnowledgeStore)(admin),
    embeddingsTarget: config.embeddingsTarget,
    toolsEnabled: tools.length > 0,
    markdown: format.markdown,
    citations,
    screen: screen && {
      context: screen,
      itemTool: itemTool && enabled.includes(itemTool) ? itemTool : null,
    },
    actions: offersActions
      ? { records: enabled.some((t) => RECORD_DIAGNOSTICS.includes(t)) }
      : null,
  });

  const agentConfig = toAgentConfig(config);
  agentConfig.providerOptions = {
    ...agentConfig.providerOptions,
    disableReasoning: true,
  };
  const toolContext: ToolContext = {
    // A SESSÃO: os diagnósticos leem com a RLS de quem pergunta.
    db: ctx.supabase,
    accountId: ctx.accountId,
    conversationId: null,
    contactId: null,
    // Rascunho: nenhuma escrita roda (e nenhuma é oferecida).
    mode: 'draft',
    dryRun: true,
    toolsConfig: {},
    aiConfig: { embeddingsTarget: config.embeddingsTarget },
    turnId,
    turnState: {},
  };
  const trusted = {
    systemPrompt: composed.systemPrompt,
    userMessages: messages
      .filter((m) => m.role === 'user')
      .map((m) => m.content),
  };

  // O que não é texto da resposta sai antes das travas, na comporta e no
  // texto gravado do mesmo jeito: marcador de ação e citação inexistente.
  const withoutMarkers = (raw: string): string => {
    const text = stripActionMarkers(raw);
    return citations ? citations.clean(text) : text;
  };
  const finalize = assistantFinalizer(trusted, maskOpts);

  // Comporta: o texto cru do modelo só sai em linhas já conferidas (E-5).
  let firstTextAt: number | null = null;
  const gate = emit
    ? createStreamGate({
        finalize: (raw) => finalize(withoutMarkers(raw)),
        minFirstChars: ASSISTANT_STREAM_MIN_FIRST_CHARS,
        onText: (delta) => {
          firstTextAt ??= now().getTime();
          emit({ type: 'text', delta });
        },
        onReset: () => {
          // O texto jogado fora não era a resposta: a medida recomeça.
          firstTextAt = null;
          emit({ type: 'reset' });
        },
      })
    : null;

  const telemetry = async (
    t: Pick<TurnTelemetryInput, 'outcome' | 'notCoveredReason' | 'replaced'> & {
      result: Pick<GenerateResult, 'toolCalls' | 'toolSources'>;
    }
  ) =>
    buildTurnTelemetry({
      outcome: t.outcome,
      notCoveredReason: t.notCoveredReason,
      replaced: t.replaced,
      promptVersionId: await promptVersion,
      hits: [...composed.hits, ...(t.result.toolSources ?? [])],
      toolCalls: t.result.toolCalls,
      latencyMs: now().getTime() - startedAt,
      firstTextMs: firstTextAt === null ? null : firstTextAt - startedAt,
      streamed: emit !== null,
      screenModule: screen?.module ?? null,
    });

  // 6. Provedor.
  let result: GenerateResult;
  try {
    result = await (deps.generate ?? defaultGenerateReply)({
      config: agentConfig,
      systemPrompt: composed.systemPrompt,
      fallbackSystemPrompt: composed.fallbackSystemPrompt,
      messages,
      tools,
      toolContext,
      // S-2: o assistente paga cada turno; laço mais curto que o das contas.
      limits: {
        maxSteps: PLATFORM_TURN_MAX_STEPS,
        maxCallsPerTurn: PLATFORM_TURN_MAX_TOOL_CALLS,
      },
      ...(emit && gate
        ? {
            onDelta: (text: string) => gate.push(text),
            onProgress: {
              onStep: () => {
                gate.discardStep();
                emit({ type: 'status', phase: 'answering' });
              },
              onToolCall: (name: string) => {
                gate.discardStep();
                emit({
                  type: 'status',
                  phase: 'tool',
                  tool: knownToolName(name),
                });
              },
            },
          }
        : {}),
    });
  } catch (err) {
    await release();
    const partial = partialOf(err);
    if (partial?.usage) {
      await logAssistantUsage(admin, {
        accountId: ctx.accountId,
        userId: ctx.userId,
        threadId: null,
        provider: config.provider,
        model: config.model,
        usage: partial.usage,
        steps: partial.steps,
        telemetry: await telemetry({
          outcome: 'provider_failed',
          result: { toolCalls: partial.toolCalls },
        }),
      });
    }
    console.error(
      '[platform assistant] provider failed:',
      (err as { code?: string } | null)?.code ?? 'unknown'
    );
    return { status: 'provider_failed' };
  }

  // 7. Coberto ou não.
  const verdict = judgeReply(
    // O mesmo corte da comporta; sem ela, citações nem ações, o de sempre.
    gate || citations || offersActions
      ? { ...result, text: withoutMarkers(result.text).trim() }
      : result,
    trusted
  );
  const notCovered = 'reason' in verdict;
  const answer =
    'reason' in verdict
      ? input.notCoveredText
      : maskAssistantText(verdict.text, maskOpts);
  // Do texto cru: os marcadores já saíram de `answer`.
  const actions =
    notCovered || !offersActions
      ? []
      : readProposedActions(result.text, { screen, records });
  // Solta o que falta da resposta; o texto fixo vai só no evento final.
  const replaced = gate?.finish(notCovered ? null : answer).replaced;
  // Só os trechos citados; sem nenhuma marca, os títulos recuperados.
  const cited = notCovered ? [] : (citations?.citedIn(answer) ?? []);
  const sources =
    notCovered || cited.length > 0
      ? cited
      : mergeSources(composed.sources, result.toolSources);

  // 8. Gravação atômica.
  const recorded = await (deps.record ?? ((a) => recordTurn(admin, a)))({
    owner,
    threadId: input.threadId,
    title: buildThreadTitle(input.message, maskOpts),
    userText: question,
    assistantText: answer,
    sources,
    actions,
    toolCalls: (result.toolCalls ?? []).map((c) => ({
      name: c.name.replace(/[^a-z0-9_]/gi, '').slice(0, 64),
      status: c.status,
    })),
    provider: config.provider,
    model: config.model,
    usage: result.usage,
    steps: result.steps ?? 1,
    telemetry: await telemetry({
      outcome: notCovered ? 'not_covered' : 'answered',
      notCoveredReason: 'reason' in verdict ? verdict.reason : null,
      replaced,
      result,
    }),
  });
  if (recorded.outcome !== 'ok') {
    await release();
    await logAssistantUsage(admin, {
      accountId: ctx.accountId,
      userId: ctx.userId,
      threadId: null,
      provider: config.provider,
      model: config.model,
      usage: result.usage,
      steps: result.steps ?? 1,
      telemetry: await telemetry({
        outcome: 'record_failed',
        replaced,
        result,
      }),
    });
    if (recorded.outcome === 'thread_not_found') return { status: 'not_found' };
    if (recorded.outcome === 'thread_full') return { status: 'thread_full' };
    return { status: 'error' };
  }

  let escalated = false;
  // O turno já está gravado: a partir daqui nada devolve a quota.
  if (notCovered) {
    const esc = await (
      deps.escalate ??
      ((a) =>
        escalateThread(admin, {
          requester: {
            accountId: ctx.accountId,
            userId: ctx.userId,
            account: ctx.account,
            userName: ctx.userName,
            userEmail: ctx.userEmail,
          },
          threadId: a.threadId,
          source: a.source,
          locale: a.locale,
        }))
    )({
      threadId: recorded.threadId,
      source: 'assistant',
      locale: input.locale,
    }).catch((err: unknown) => {
      console.error(
        '[platform assistant] escalation threw:',
        err instanceof Error ? err.name : 'unknown'
      );
      return { outcome: 'error' as const };
    });
    escalated = esc.outcome === 'ok';
  }

  return {
    status: 'ok',
    threadId: recorded.threadId,
    message: {
      id: recorded.messageId,
      role: 'assistant',
      content: answer,
      sources,
      actions,
    },
    escalated,
    quota: { used: claim.used, limit: claim.limit },
    ...(replaced !== undefined ? { replaced } : {}),
  };
}
