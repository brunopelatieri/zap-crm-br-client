// ============================================================
// Uso e custo do assistente, lado do console (SPEC 091 A-6, §5.3):
// tokens e custo por conta e por dia, total do mês e % do orçamento diário.
//
// Fonte: `platform_assistant_usage` (uma linha por turno; a F3 grava). O dia
// é o de America/Sao_Paulo, o mesmo do orçamento (`claim_platform_
// assistant_message`, 115). Sem RPC de agregação (esta fase não tem
// migração): as linhas do período são lidas em páginas e somadas aqui, com
// teto de `USAGE_MAX_ROWS` — passou disso, `truncated: true` e a tela avisa.
//
// `cost_usd` é o `usage.cost` que o provedor devolveu; pode ser nulo (o
// provedor não informou), e nulo NÃO soma como zero escondido: `costKnown`
// diz quantas linhas tinham custo.
// ============================================================

import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import { getPlatformAssistantStatus } from '../config';
import type { AssistantAdminCtx } from './context';

export const USAGE_TABLE = 'platform_assistant_usage';
export const USAGE_TIMEZONE = 'America/Sao_Paulo';
export const USAGE_DEFAULT_DAYS = 30;
export const USAGE_MAX_DAYS = 90;
export const USAGE_PAGE_SIZE = 1000;
export const USAGE_MAX_ROWS = 50_000;
/** São Paulo não tem horário de verão desde 2019: o deslocamento é fixo. */
const SAO_PAULO_OFFSET = '-03:00';

/** `YYYY-MM-DD` do instante no fuso de São Paulo. */
export function saoPauloDay(instant: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: USAGE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Meia-noite de São Paulo do dia `YYYY-MM-DD`, como instante. */
export function saoPauloMidnight(day: string): Date {
  return new Date(`${day}T00:00:00${SAO_PAULO_OFFSET}`);
}

export interface UsageTotals {
  turns: number;
  tokens: number;
  prompt_tokens: number;
  completion_tokens: number;
  /** Soma do custo das linhas que o informaram. */
  cost_usd: number;
  /** Quantas linhas tinham custo (o resto não foi informado pelo provedor). */
  cost_known_turns: number;
}

export interface UsageByDay extends UsageTotals {
  day: string;
}

export interface UsageByAccount extends UsageTotals {
  account_id: string | null;
  /** Nome da conta; null se foi excluída (a linha de uso sobrevive com `account_id` nulo). */
  account_name: string | null;
}

export interface AssistantUsageReport {
  timezone: string;
  days: number;
  from_day: string;
  to_day: string;
  by_day: UsageByDay[];
  by_account: UsageByAccount[];
  /** Mês corrente (America/Sao_Paulo), independente da janela `days`. */
  month: UsageTotals & { month: string };
  /** Hoje contra o orçamento diário configurado. */
  today: {
    day: string;
    tokens: number;
    budget: number;
    percent_of_budget: number;
  };
  /** Passou de `USAGE_MAX_ROWS` linhas: os totais estão incompletos. */
  truncated: boolean;
}

function emptyTotals(): UsageTotals {
  return {
    turns: 0,
    tokens: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    cost_usd: 0,
    cost_known_turns: 0,
  };
}

interface UsageRow {
  account_id: string | null;
  prompt_tokens: number | null;
  completion_tokens: number | null;
  total_tokens: number | null;
  cost_usd: number | string | null;
  created_at: string;
}

function addRow(totals: UsageTotals, row: UsageRow): void {
  const prompt = Number(row.prompt_tokens ?? 0);
  const completion = Number(row.completion_tokens ?? 0);
  const total = Number(row.total_tokens ?? prompt + completion);
  totals.turns += 1;
  totals.tokens += total;
  totals.prompt_tokens += prompt;
  totals.completion_tokens += completion;
  if (row.cost_usd !== null && row.cost_usd !== undefined) {
    const cost = Number(row.cost_usd);
    if (Number.isFinite(cost)) {
      totals.cost_usd += cost;
      totals.cost_known_turns += 1;
    }
  }
}

function roundCost(totals: UsageTotals): UsageTotals {
  return { ...totals, cost_usd: Math.round(totals.cost_usd * 1e6) / 1e6 };
}

/** Querystring do `GET /usage`: `days` (1 a 90, padrão 30). */
export function parseUsageQuery(
  params: URLSearchParams
): ConsoleResult<{ days: number }> {
  const raw = params.get('days');
  if (raw === null) return { ok: true, data: { days: USAGE_DEFAULT_DAYS } };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > USAGE_MAX_DAYS) {
    return fail(
      400,
      'bad_request',
      `'days' must be an integer between 1 and ${USAGE_MAX_DAYS}`
    );
  }
  return { ok: true, data: { days: n } };
}

/**
 * Agrega as linhas de uso. Pura (recebe as linhas): o serviço lê do banco e
 * chama isto, e o teste cobre a soma sem banco.
 */
export function aggregateUsage(args: {
  rows: UsageRow[];
  now: Date;
  days: number;
  budget: number;
  accountNames: Map<string, string>;
  truncated: boolean;
}): AssistantUsageReport {
  const { rows, now, days, budget, accountNames, truncated } = args;
  const today = saoPauloDay(now);
  const month = today.slice(0, 7);
  const fromDay = saoPauloDay(
    new Date(now.getTime() - (days - 1) * 86_400_000)
  );

  const byDay = new Map<string, UsageTotals>();
  const byAccount = new Map<string | null, UsageTotals>();
  const monthTotals = emptyTotals();
  const todayTotals = emptyTotals();

  for (const row of rows) {
    const day = saoPauloDay(new Date(row.created_at));
    if (day.startsWith(month)) addRow(monthTotals, row);
    if (day === today) addRow(todayTotals, row);
    if (day >= fromDay && day <= today) {
      let d = byDay.get(day);
      if (!d) byDay.set(day, (d = emptyTotals()));
      addRow(d, row);
      const key = row.account_id ?? null;
      let a = byAccount.get(key);
      if (!a) byAccount.set(key, (a = emptyTotals()));
      addRow(a, row);
    }
  }

  return {
    timezone: USAGE_TIMEZONE,
    days,
    from_day: fromDay,
    to_day: today,
    by_day: [...byDay.entries()]
      .sort(([a], [b]) => (a < b ? 1 : -1))
      .map(([day, t]) => ({ day, ...roundCost(t) })),
    by_account: [...byAccount.entries()]
      .map(([accountId, t]) => ({
        account_id: accountId,
        account_name: accountId ? (accountNames.get(accountId) ?? null) : null,
        ...roundCost(t),
      }))
      .sort((a, b) => b.tokens - a.tokens),
    month: { month, ...roundCost(monthTotals) },
    today: {
      day: today,
      tokens: todayTotals.tokens,
      budget,
      percent_of_budget:
        budget > 0 ? Math.round((todayTotals.tokens / budget) * 1000) / 10 : 0,
    },
    truncated,
  };
}

export async function getAssistantUsage(
  ctx: AssistantAdminCtx,
  input: { days: number },
  now: Date = new Date()
): Promise<ConsoleResult<AssistantUsageReport>> {
  const today = saoPauloDay(now);
  const windowStart = saoPauloDay(
    new Date(now.getTime() - (input.days - 1) * 86_400_000)
  );
  const monthStart = `${today.slice(0, 7)}-01`;
  const since = saoPauloMidnight(
    windowStart < monthStart ? windowStart : monthStart
  );

  let budget: number;
  try {
    budget = (await getPlatformAssistantStatus(ctx.db)).dailyTokenBudget;
  } catch {
    return fail(500, 'internal_error', 'Failed to load the usage');
  }

  const rows: UsageRow[] = [];
  // Mais recentes primeiro: se estourar o teto, o que se perde é o mais antigo
  // (o consumo de HOJE contra o orçamento nunca fica de fora).
  let truncated = false;
  for (let from = 0; ; from += USAGE_PAGE_SIZE) {
    const { data, error } = await ctx.db
      .from(USAGE_TABLE)
      .select(
        'account_id, prompt_tokens, completion_tokens, total_tokens, cost_usd, created_at'
      )
      .gte('created_at', since.toISOString())
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, from + USAGE_PAGE_SIZE - 1);
    if (error) return fail(500, 'internal_error', 'Failed to load the usage');
    const page = (data ?? []) as unknown as UsageRow[];
    rows.push(...page);
    if (page.length < USAGE_PAGE_SIZE) break;
    if (rows.length >= USAGE_MAX_ROWS) {
      truncated = true;
      break;
    }
  }

  const accountIds = [
    ...new Set(
      rows.map((r) => r.account_id).filter((id): id is string => !!id)
    ),
  ];
  const accountNames = new Map<string, string>();
  for (let i = 0; i < accountIds.length; i += 200) {
    const { data } = await ctx.db
      .from('accounts')
      .select('id, name')
      .in('id', accountIds.slice(i, i + 200));
    for (const a of (data ?? []) as { id: string; name: string }[]) {
      accountNames.set(a.id, a.name);
    }
  }

  return {
    ok: true,
    data: aggregateUsage({
      rows,
      now,
      days: input.days,
      budget,
      accountNames,
      truncated,
    }),
  };
}
