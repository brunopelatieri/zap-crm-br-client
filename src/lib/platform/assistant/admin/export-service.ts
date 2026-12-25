// ============================================================
// Exportação `.jsonl` das respostas aprovadas (SPEC 093 E-16, §5.11).
//
// Lê SÓ o que o proprietário aprovou e que ainda existe: a revisão sai em
// cascata com a mensagem, então nada sobrevive aos 90 dias nem à exclusão da
// conversa. Nenhuma cópia é gravada no banco.
//
// O que garante que o arquivo não identifica ninguém:
//   * cada texto é mascarado DE NOVO aqui (a resposta ideal, escrita no
//     console, passa pela máscara só neste ponto), e identificador no meio do
//     texto (UUID) sai também;
//   * a linha é montada campo a campo: conta, usuário, fio, mensagem,
//     documento e data nunca entram no objeto exportado;
//   * o `id` é sorteado a cada exportação e as linhas saem na ordem dele: a
//     ordem do arquivo não conta a cronologia.
//
// `chat` leva só o PAR pergunta e resposta, sem o histórico anterior: a
// aprovação é de uma resposta, e as outras do fio podem não ter sido lidas.
// ============================================================

import { randomBytes } from 'node:crypto';

import { UUID_RE } from '@/lib/ai/tuning/mask';
import { writePlatformAudit } from '@/lib/platform/audit';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import {
  FEEDBACK_TABLE,
  toFeedbackRating,
  toFeedbackReason,
  type FeedbackRating,
  type FeedbackReason,
} from '../feedback';
import { stripCitationMarks } from '../citations';
import { maskAssistantText } from '../mask';
import type { AssistantAdminCtx } from './context';
import { loadPromptVersionLabels } from './prompt-labels';
import { REVIEWS_TABLE } from './review-service';
import { MESSAGES_TABLE } from './threads-service';
import { USAGE_TABLE } from './usage-service';

export const EXPORT_FORMATS = ['eval', 'chat'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** Aprovadas por arquivo, as mais recentes; passou disso, `truncated`. */
export const EXPORT_MAX_CASES = 2000;
/** Ids por consulta `in`: cabe na URL do PostgREST. */
const ID_BATCH = 100;
/** Um fio tem até 20 perguntas: o lote fica abaixo das 1.000 linhas por página. */
const THREAD_BATCH = 40;

/** Uma resposta aprovada, como veio do banco. Não sai daqui. */
export interface ApprovedCase {
  question: string;
  answer: string;
  idealAnswer: string | null;
  /** `sources` gravado: `{ title, section?, document_id?… }`. */
  sources: unknown;
  rating: FeedbackRating | null;
  reason: FeedbackReason | null;
  model: string | null;
  promptVersion: string | null;
}

export interface AssistantExport {
  format: ExportFormat;
  /** Uma linha JSON por registro, com quebra no fim; vazio sem registros. */
  jsonl: string;
  lines: number;
  /** Linhas com algum texto que mudou na segunda máscara. */
  linesChanged: number;
  /** Aprovadas que não entraram (sem a pergunta, ou texto vazio). */
  skipped: number;
  /** Havia mais de `EXPORT_MAX_CASES` aprovadas. */
  truncated: boolean;
}

/** Querystring do `GET …/quality/export`: `format` (padrão `eval`). */
export function parseExportQuery(
  params: URLSearchParams
): ConsoleResult<{ format: ExportFormat }> {
  const raw = params.get('format') ?? 'eval';
  const format = EXPORT_FORMATS.find((f) => f === raw);
  if (!format) {
    return fail(
      400,
      'bad_request',
      `'format' must be one of: ${EXPORT_FORMATS.join(', ')}`
    );
  }
  return { ok: true, data: { format } };
}

/** "Título › Seção", ou só o título. Nada mais da fonte sai. */
function sourceLabels(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const s of raw as ({ title?: unknown; section?: unknown } | null)[]) {
    const title = typeof s?.title === 'string' ? s.title.trim() : '';
    if (!title) continue;
    const section = typeof s?.section === 'string' ? s.section.trim() : '';
    out.add(section ? `${title} › ${section}` : title);
  }
  return [...out];
}

/** Pura: o arquivo de uma lista de respostas aprovadas. */
export function buildAssistantExport(
  format: ExportFormat,
  cases: readonly ApprovedCase[],
  randomId: () => string = () => randomBytes(6).toString('hex')
): Pick<AssistantExport, 'jsonl' | 'lines' | 'linesChanged' | 'skipped'> {
  const lines = new Map<string, string>();
  let linesChanged = 0;
  let skipped = 0;

  for (const c of cases) {
    let changed = false;
    const clean = (text: string): string => {
      const before = text.trim();
      const after = maskAssistantText(before.replace(UUID_RE, '[id]')).trim();
      if (after !== before) changed = true;
      return after;
    };
    const question = clean(c.question);
    // `[n]` aponta para fontes do turno: fora da tela não quer dizer nada, e
    // tirá-lo não conta como dado mascarado.
    const answer = clean(stripCitationMarks(c.answer));
    const ideal = c.idealAnswer
      ? clean(stripCitationMarks(c.idealAnswer)) || null
      : null;
    if (!question || !answer) {
      skipped++;
      continue;
    }

    let id: string;
    do id = `c-${randomId()}`;
    while (lines.has(id));
    const row =
      format === 'chat'
        ? {
            messages: [
              { role: 'user', content: question },
              { role: 'assistant', content: ideal ?? answer },
            ],
          }
        : {
            id,
            question,
            answer,
            ideal_answer: ideal,
            sources: sourceLabels(c.sources).map(clean),
            rating: c.rating,
            reason: c.reason,
            model: c.model,
            prompt_version: c.promptVersion,
          };
    // `JSON.stringify` escapa a quebra de linha: um objeto = uma linha.
    lines.set(id, JSON.stringify(row));
    if (changed) linesChanged++;
  }

  const sorted = [...lines.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, line]) => line);
  return {
    jsonl: sorted.length > 0 ? `${sorted.join('\n')}\n` : '',
    lines: sorted.length,
    linesChanged,
    skipped,
  };
}

interface ReviewRow {
  message_id: string;
  ideal_answer: string | null;
}

interface AnswerRow {
  id: string;
  thread_id: string;
  content: string;
  sources: unknown;
  created_at: string;
}

interface QuestionRow {
  thread_id: string;
  content: string;
  created_at: string;
}

interface UsageRow {
  message_id: string;
  model: string | null;
  prompt_version_id: string | null;
}

interface FeedbackRow {
  message_id: string;
  rating: unknown;
  reason: unknown;
}

/** Consulta em lotes de ids; lança se o banco falhar. */
async function inBatches<T>(
  ids: readonly string[],
  size: number,
  read: (batch: string[]) => PromiseLike<{ data: unknown; error: unknown }>
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += size) {
    const { data, error } = await read(ids.slice(i, i + size));
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
  }
  return out;
}

async function loadApproved(
  ctx: AssistantAdminCtx
): Promise<{ cases: ApprovedCase[]; missing: number; truncated: boolean }> {
  const { db } = ctx;
  const PAGE = 1000;
  const reviews: ReviewRow[] = [];
  // Uma linha além do teto diz se sobrou alguma.
  while (reviews.length <= EXPORT_MAX_CASES) {
    const from = reviews.length;
    const to = Math.min(from + PAGE - 1, EXPORT_MAX_CASES);
    const { data, error } = await db
      .from(REVIEWS_TABLE)
      .select('message_id, ideal_answer')
      .eq('verdict', 'approved')
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);
    if (error) throw error;
    const page = (data ?? []) as ReviewRow[];
    reviews.push(...page);
    if (page.length < to - from + 1) break;
  }
  const truncated = reviews.length > EXPORT_MAX_CASES;
  const ideals = new Map(
    reviews
      .slice(0, EXPORT_MAX_CASES)
      .map((r) => [r.message_id, r.ideal_answer])
  );
  const ids = [...ideals.keys()];
  if (ids.length === 0) return { cases: [], missing: 0, truncated };

  const [answers, usage, feedback, versions] = await Promise.all([
    inBatches<AnswerRow>(ids, ID_BATCH, (batch) =>
      db
        .from(MESSAGES_TABLE)
        .select('id, thread_id, content, sources, created_at')
        .eq('role', 'assistant')
        .in('id', batch)
    ),
    inBatches<UsageRow>(ids, ID_BATCH, (batch) =>
      db
        .from(USAGE_TABLE)
        .select('message_id, model, prompt_version_id')
        .in('message_id', batch)
    ),
    inBatches<FeedbackRow>(ids, ID_BATCH, (batch) =>
      db
        .from(FEEDBACK_TABLE)
        .select('message_id, rating, reason')
        .in('message_id', batch)
    ),
    loadPromptVersionLabels(ctx),
  ]);

  // Pergunta e resposta são gravadas na mesma transação, com o MESMO
  // `created_at` (117): fio e instante identificam o turno sem depender de
  // ordem, também numa conversa longa.
  const turnKey = (r: { thread_id: string; created_at: string }) =>
    `${r.thread_id} ${r.created_at}`;
  const questions = new Map(
    (
      await inBatches<QuestionRow>(
        [...new Set(answers.map((a) => a.thread_id))],
        THREAD_BATCH,
        (batch) =>
          db
            .from(MESSAGES_TABLE)
            .select('thread_id, content, created_at')
            .eq('role', 'user')
            .in('thread_id', batch)
      )
    ).map((q) => [turnKey(q), q.content])
  );

  const usageOf = new Map(usage.map((u) => [u.message_id, u]));
  const feedbackOf = new Map(feedback.map((f) => [f.message_id, f]));
  const cases: ApprovedCase[] = [];
  let missing = 0;
  for (const a of answers) {
    const question = questions.get(turnKey(a));
    if (question === undefined) {
      missing++;
      continue;
    }
    const u = usageOf.get(a.id);
    const f = feedbackOf.get(a.id);
    cases.push({
      question,
      answer: a.content,
      idealAnswer: ideals.get(a.id) ?? null,
      sources: a.sources,
      rating: toFeedbackRating(f?.rating),
      reason: toFeedbackReason(f?.reason),
      model: u?.model ?? null,
      promptVersion: u?.prompt_version_id
        ? (versions.get(u.prompt_version_id) ?? null)
        : null,
    });
  }
  return { cases, missing, truncated };
}

/** O arquivo das respostas aprovadas, com uma linha de auditoria. */
export async function exportApprovedAnswers(
  ctx: AssistantAdminCtx,
  input: { format: ExportFormat }
): Promise<ConsoleResult<AssistantExport>> {
  let loaded: Awaited<ReturnType<typeof loadApproved>>;
  try {
    loaded = await loadApproved(ctx);
  } catch (err) {
    console.error(
      '[platform assistant] export failed:',
      (err as { code?: string } | null)?.code ?? 'unknown'
    );
    return fail(500, 'internal_error', 'Failed to export the answers');
  }
  const built = buildAssistantExport(input.format, loaded.cases);
  const data: AssistantExport = {
    format: input.format,
    ...built,
    skipped: built.skipped + loaded.missing,
    truncated: loaded.truncated,
  };
  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.export',
    payload: {
      format: data.format,
      lines: data.lines,
      linesChanged: data.linesChanged,
      skipped: data.skipped,
      truncated: data.truncated,
      ...(ctx.keyId ? { keyId: ctx.keyId } : null),
    },
  });
  return { ok: true, data };
}
