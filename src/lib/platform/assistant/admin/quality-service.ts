// ============================================================
// Aba Qualidade (SPEC 093 §5.8): agregados do uso do assistente, SEM TEXTO.
//
// Fonte: a telemetria de turno em `platform_assistant_usage` (13 meses). Só
// contam as linhas com `outcome`: as anteriores à F1 não têm telemetria, e o
// avaliador grava o gasto sem ela de propósito (não é uso de cliente).
//
// Saem daqui contagens, taxas, percentis, ids e valores de lista fechada,
// mais o título dos documentos da base do PRODUTO (conteúdo do próprio
// proprietário). Nenhuma pergunta, resposta ou comentário, e nenhuma conta
// ou usuário: a conversa se lê pela aba Conversas, enquanto existir.
//
// Sem RPC de agregação (a F3 não tem migração): as linhas do período são
// lidas em páginas e somadas aqui, com teto (`truncated`).
// ============================================================

import { isUuid } from '@/lib/api/uuid';
import { PLATFORM_KB_DOCUMENTS_TABLE } from '@/lib/ai/platform-store';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import { FEEDBACK_TABLE, toFeedbackReason } from '../feedback';
import type { AssistantAdminCtx } from './context';
import { loadPromptVersionLabels } from './prompt-labels';
import {
  saoPauloDay,
  saoPauloMidnight,
  USAGE_TABLE,
  USAGE_TIMEZONE,
} from './usage-service';

export const QUALITY_DEFAULT_DAYS = 30;
/** A telemetria fica 13 meses. */
export const QUALITY_MAX_DAYS = 400;
export const QUALITY_PAGE_SIZE = 1000;
export const QUALITY_MAX_ROWS = 50_000;
export const QUALITY_TOP_DOCUMENTS = 10;
export const QUALITY_NEVER_RETRIEVED_LIMIT = 100;
export const QUALITY_FLAGGED_LIMIT = 50;

export const NOT_COVERED_REASONS = [
  'handoff',
  'step_limit',
  'empty',
  'link_guard',
] as const;
const OUTCOMES = [
  'answered',
  'not_covered',
  'provider_failed',
  'record_failed',
] as const;
type Outcome = (typeof OUTCOMES)[number];

export interface QualityQuery {
  /** Dias de America/Sao_Paulo, inclusivos. */
  from: string;
  to: string;
  model?: string;
  promptVersionId?: string;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

function isDay(value: string): boolean {
  if (!DAY_RE.test(value)) return false;
  const t = Date.parse(`${value}T12:00:00Z`);
  // `2026-02-31` vira março: não é um dia.
  return Number.isFinite(t) && new Date(t).toISOString().startsWith(value);
}

const shiftDay = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/** `?from&to&model&prompt_version`. Padrão: os últimos 30 dias. */
export function parseQualityQuery(
  params: URLSearchParams,
  now: Date = new Date()
): ConsoleResult<QualityQuery> {
  const to = params.get('to') || saoPauloDay(now);
  if (!isDay(to)) {
    return fail(400, 'bad_request', "'to' must be a date (YYYY-MM-DD)");
  }
  const from = params.get('from') || shiftDay(to, -(QUALITY_DEFAULT_DAYS - 1));
  if (!isDay(from)) {
    return fail(400, 'bad_request', "'from' must be a date (YYYY-MM-DD)");
  }
  if (from > to) {
    return fail(400, 'bad_request', "'from' must not be after 'to'");
  }
  if (shiftDay(from, QUALITY_MAX_DAYS - 1) < to) {
    return fail(
      400,
      'bad_request',
      `The period must be at most ${QUALITY_MAX_DAYS} days`
    );
  }
  const out: QualityQuery = { from, to };
  const model = params.get('model');
  if (model) {
    if (model.length > 200) {
      return fail(400, 'bad_request', "'model' is too long");
    }
    out.model = model;
  }
  const promptVersion = params.get('prompt_version');
  if (promptVersion) {
    if (!isUuid(promptVersion)) {
      return fail(400, 'bad_request', "'prompt_version' must be a version id");
    }
    out.promptVersionId = promptVersion;
  }
  return { ok: true, data: out };
}

export interface QualityRow {
  outcome: string | null;
  not_covered_reason: string | null;
  rating: number | null;
  retrieval: unknown;
  tool_trace: unknown;
  latency_ms: number | null;
  first_text_ms: number | null;
  streamed: boolean | null;
  replaced: boolean | null;
  steps: number | null;
  model: string | null;
  prompt_version_id: string | null;
  message_id: string | null;
  thread_id: string | null;
  created_at: string;
}

export interface QualityDocument {
  id: string;
  title: string;
}

export interface Percentiles {
  count: number;
  avg: number | null;
  p50: number | null;
  p95: number | null;
}

export interface FlaggedAnswer {
  /** null = a conversa já saiu (90 dias ou o usuário apagou). */
  thread_id: string | null;
  message_id: string | null;
  created_at: string;
  rating: 'up' | 'down' | null;
  outcome: Outcome;
  not_covered_reason: string | null;
  /** Motivo do 👎, se a conversa ainda existe. */
  reason: string | null;
  model: string | null;
}

export interface QualityReport {
  timezone: string;
  from_day: string;
  to_day: string;
  truncated: boolean;
  /** Valores presentes no período, para os filtros. */
  filters: {
    models: string[];
    prompt_versions: { id: string; label: string }[];
  };
  turns: number;
  /** Turnos com resposta gravada (respondidas + encaminhadas). */
  answers: number;
  outcomes: Record<Outcome, number>;
  feedback: {
    up: number;
    down: number;
    /** Sobre `answers`, de 0 a 1. */
    up_rate: number;
    down_rate: number;
    reasons: { reason: string; count: number }[];
  };
  handoff: {
    total: number;
    rate: number;
    by_reason: { reason: string; count: number }[];
  };
  retrieval: {
    without_hits: number;
    without_hits_rate: number;
    top_documents: { id: string; title: string | null; count: number }[];
    never_retrieved: QualityDocument[];
    never_retrieved_total: number;
  };
  latency: { total: Percentiles; first_text: Percentiles };
  steps: {
    avg_steps: number | null;
    avg_tool_calls: number | null;
    tools: { name: string; calls: number; errors: number }[];
  };
  stream: { streamed: number; replaced: number; replaced_rate: number };
  flagged: FlaggedAnswer[];
  flagged_total: number;
}

const ratio = (part: number, whole: number): number =>
  whole > 0 ? Math.round((part / whole) * 10_000) / 10_000 : 0;

const average = (sum: number, count: number): number | null =>
  count > 0 ? Math.round((sum / count) * 100) / 100 : null;

/** Posto mais próximo (sem interpolar). */
export function percentiles(values: number[]): Percentiles {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p: number) =>
    sorted.length
      ? sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)]
      : null;
  const avg = average(
    sorted.reduce((a, b) => a + b, 0),
    sorted.length
  );
  return {
    count: sorted.length,
    avg: avg === null ? null : Math.round(avg),
    p50: at(0.5),
    p95: at(0.95),
  };
}

function byCount<K extends string>(
  map: Map<string, number>,
  key: K
): ({ count: number } & Record<K, string>)[] {
  return [...map.entries()]
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .map(([name, count]) => ({ [key]: name, count })) as ({
    count: number;
  } & Record<K, string>)[];
}

const bump = (map: Map<string, number>, key: string) =>
  map.set(key, (map.get(key) ?? 0) + 1);

/** Pura: recebe as linhas JÁ filtradas por período, modelo e versão. */
export function aggregateQuality(args: {
  rows: QualityRow[];
  /** `message_id` → motivo do 👎. */
  reasons: Map<string, string>;
  /** Documentos ligados e indexados da base do produto. */
  documents: QualityDocument[];
  /** Títulos de qualquer documento que ainda existe. */
  titles: Map<string, string>;
}): Omit<
  QualityReport,
  'timezone' | 'from_day' | 'to_day' | 'truncated' | 'filters'
> {
  const outcomes: Record<Outcome, number> = {
    answered: 0,
    not_covered: 0,
    provider_failed: 0,
    record_failed: 0,
  };
  let turns = 0;
  let up = 0;
  let down = 0;
  let withoutHits = 0;
  let streamed = 0;
  let replaced = 0;
  let stepsSum = 0;
  let toolCalls = 0;
  const reasonCounts = new Map<string, number>();
  const handoffReasons = new Map<string, number>();
  const documentCounts = new Map<string, number>();
  const tools = new Map<string, { calls: number; errors: number }>();
  const latency: number[] = [];
  const firstText: number[] = [];
  const flagged: FlaggedAnswer[] = [];

  for (const row of args.rows) {
    const outcome = OUTCOMES.find((o) => o === row.outcome);
    if (!outcome) continue;
    turns += 1;
    outcomes[outcome] += 1;

    const reason =
      row.rating === -1 && row.message_id
        ? (args.reasons.get(row.message_id) ?? null)
        : null;
    if (row.rating === 1) up += 1;
    if (row.rating === -1) down += 1;
    if (reason) bump(reasonCounts, reason);

    if (outcome === 'not_covered' && row.not_covered_reason) {
      bump(handoffReasons, row.not_covered_reason);
    }

    const hits = Array.isArray(row.retrieval) ? row.retrieval : [];
    if (hits.length === 0) withoutHits += 1;
    // Um documento conta uma vez por turno, com quantos trechos vier.
    const seen = new Set<string>();
    for (const hit of hits) {
      const id = (hit as { document_id?: unknown } | null)?.document_id;
      if (typeof id === 'string') seen.add(id);
    }
    for (const id of seen) bump(documentCounts, id);

    stepsSum += Number(row.steps ?? 0);
    for (const call of Array.isArray(row.tool_trace) ? row.tool_trace : []) {
      const { name, status } = (call ?? {}) as {
        name?: unknown;
        status?: unknown;
      };
      if (typeof name !== 'string') continue;
      toolCalls += 1;
      const tool = tools.get(name) ?? { calls: 0, errors: 0 };
      tool.calls += 1;
      if (status === 'error') tool.errors += 1;
      tools.set(name, tool);
    }

    if (typeof row.latency_ms === 'number') latency.push(row.latency_ms);
    if (typeof row.first_text_ms === 'number') {
      firstText.push(row.first_text_ms);
    }
    if (row.streamed === true) {
      streamed += 1;
      if (row.replaced === true) replaced += 1;
    }

    if (row.rating === -1 || outcome === 'not_covered') {
      flagged.push({
        thread_id: row.message_id ? row.thread_id : null,
        message_id: row.message_id,
        created_at: row.created_at,
        rating: row.rating === 1 ? 'up' : row.rating === -1 ? 'down' : null,
        outcome,
        not_covered_reason: row.not_covered_reason,
        reason,
        model: row.model,
      });
    }
  }

  const answers = outcomes.answered + outcomes.not_covered;
  const never = args.documents
    .filter((d) => !documentCounts.has(d.id))
    .sort((a, b) => a.title.localeCompare(b.title));

  return {
    turns,
    answers,
    outcomes,
    feedback: {
      up,
      down,
      up_rate: ratio(up, answers),
      down_rate: ratio(down, answers),
      reasons: byCount(reasonCounts, 'reason'),
    },
    handoff: {
      total: outcomes.not_covered,
      rate: ratio(outcomes.not_covered, answers),
      by_reason: byCount(handoffReasons, 'reason'),
    },
    retrieval: {
      without_hits: withoutHits,
      without_hits_rate: ratio(withoutHits, turns),
      top_documents: byCount(documentCounts, 'id')
        .slice(0, QUALITY_TOP_DOCUMENTS)
        .map((d) => ({
          id: d.id,
          title: args.titles.get(d.id) ?? null,
          count: d.count,
        })),
      never_retrieved: never.slice(0, QUALITY_NEVER_RETRIEVED_LIMIT),
      never_retrieved_total: never.length,
    },
    latency: {
      total: percentiles(latency),
      first_text: percentiles(firstText),
    },
    steps: {
      avg_steps: average(stepsSum, turns),
      avg_tool_calls: average(toolCalls, turns),
      tools: [...tools.entries()]
        .sort(([, a], [, b]) => b.calls - a.calls)
        .map(([name, t]) => ({ name, ...t })),
    },
    stream: { streamed, replaced, replaced_rate: ratio(replaced, streamed) },
    flagged: flagged
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
      .slice(0, QUALITY_FLAGGED_LIMIT),
    flagged_total: flagged.length,
  };
}

const FAILED = () =>
  fail(500, 'internal_error', 'Failed to load the quality report');

export async function getAssistantQuality(
  ctx: AssistantAdminCtx,
  query: QualityQuery
): Promise<ConsoleResult<QualityReport>> {
  const since = saoPauloMidnight(query.from).toISOString();
  const until = saoPauloMidnight(shiftDay(query.to, 1)).toISOString();

  // Mais recentes primeiro: estourado o teto, o que se perde é o mais antigo.
  const all: QualityRow[] = [];
  let truncated = false;
  for (let from = 0; ; from += QUALITY_PAGE_SIZE) {
    const { data, error } = await ctx.db
      .from(USAGE_TABLE)
      .select(
        'outcome, not_covered_reason, rating, retrieval, tool_trace, latency_ms, first_text_ms, streamed, replaced, steps, model, prompt_version_id, message_id, thread_id, created_at'
      )
      .not('outcome', 'is', null)
      .gte('created_at', since)
      .lt('created_at', until)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + QUALITY_PAGE_SIZE - 1);
    if (error) return FAILED();
    const page = (data ?? []) as unknown as QualityRow[];
    all.push(...page);
    if (page.length < QUALITY_PAGE_SIZE) break;
    if (all.length >= QUALITY_MAX_ROWS) {
      truncated = true;
      break;
    }
  }

  const rows = all.filter(
    (r) =>
      (!query.model || r.model === query.model) &&
      (!query.promptVersionId || r.prompt_version_id === query.promptVersionId)
  );

  // Motivo do 👎: mora no voto (que sai com a conversa), não na linha de uso.
  const reasons = new Map<string, string>();
  if (rows.some((r) => r.rating === -1)) {
    for (let from = 0; from < QUALITY_MAX_ROWS; from += QUALITY_PAGE_SIZE) {
      const { data, error } = await ctx.db
        .from(FEEDBACK_TABLE)
        .select('message_id, reason')
        .eq('rating', -1)
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + QUALITY_PAGE_SIZE - 1);
      if (error) return FAILED();
      const page = (data ?? []) as { message_id: string; reason: unknown }[];
      for (const vote of page) {
        const reason = toFeedbackReason(vote.reason);
        if (reason) reasons.set(vote.message_id, reason);
      }
      if (page.length < QUALITY_PAGE_SIZE) break;
    }
  }

  // Até 500 documentos (limite da base): cabe numa leitura.
  const { data: docs, error: docsError } = await ctx.db
    .from(PLATFORM_KB_DOCUMENTS_TABLE)
    .select('id, title, status, is_enabled')
    .limit(1000);
  if (docsError) return FAILED();
  const documents = (docs ?? []) as {
    id: string;
    title: string;
    status: string;
    is_enabled: boolean;
  }[];

  let labels: Map<string, string>;
  try {
    labels = await loadPromptVersionLabels(ctx);
  } catch {
    return FAILED();
  }

  return {
    ok: true,
    data: {
      timezone: USAGE_TIMEZONE,
      from_day: query.from,
      to_day: query.to,
      truncated,
      filters: {
        models: [
          ...new Set(all.map((r) => r.model).filter((m): m is string => !!m)),
        ].sort(),
        prompt_versions: [...new Set(all.map((r) => r.prompt_version_id))]
          .filter((id): id is string => !!id)
          .map((id) => ({ id, label: labels.get(id) ?? '?' }))
          .sort((a, b) =>
            b.label.localeCompare(a.label, 'en', { numeric: true })
          ),
      },
      ...aggregateQuality({
        rows,
        reasons,
        documents: documents
          .filter((d) => d.is_enabled && d.status === 'ready')
          .map((d) => ({ id: d.id, title: d.title })),
        titles: new Map(documents.map((d) => [d.id, d.title])),
      }),
    },
  };
}
