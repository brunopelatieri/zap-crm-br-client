import { maskAssistantLimited } from '../mask';
import {
  DIAGNOSTIC_LIST_LIMIT,
  FAILURE_WINDOW_DAYS,
  FREE_TEXT_MAX,
  daysAgoIso,
  minutesBetween,
  recordField,
  shortName,
  type DiagnosticContext,
  type DiagnosticResult,
} from './types';

interface LogRow {
  automation_id: string;
  status: string | null;
  trigger_event: string | null;
  error_message: string | null;
  created_at: string | null;
}

interface AutomationRow {
  id: string;
  name: string | null;
  trigger_type: string | null;
  is_active: boolean | null;
  channel_id: string | null;
  execution_count: number | null;
  last_executed_at: string | null;
}

/** Execuções lidas da automação aberta na tela. */
const ON_SCREEN_RUNS = 5;

/** Código de gatilho: só `[a-z0-9_]`, ≤ 40 (o resto vira `other`). */
function triggerCode(v: string | null): string | null {
  if (!v) return null;
  return /^[a-z0-9_]{1,40}$/.test(v) ? v : 'other';
}

/**
 * A automação aberta na tela, de qualquer data. "Não dispara" quase nunca
 * deixa registro: por isso saem se está ligada, o gatilho, o alcance e quando
 * rodou por último, com ou sem falha. null = não achada.
 */
async function onScreen(ctx: DiagnosticContext, id: string) {
  const [automation, logs] = await Promise.all([
    ctx.db
      .from('automations')
      .select(
        'id, name, trigger_type, is_active, channel_id, execution_count, last_executed_at'
      )
      .eq('account_id', ctx.accountId)
      .eq('id', id)
      .maybeSingle(),
    ctx.db
      .from('automation_logs')
      .select('automation_id, status, trigger_event, error_message, created_at')
      .eq('account_id', ctx.accountId)
      .eq('automation_id', id)
      .order('created_at', { ascending: false })
      .limit(ON_SCREEN_RUNS),
  ]);
  if (automation.error) throw automation.error;
  if (logs.error) throw logs.error;
  if (!automation.data) return null;
  const a = automation.data as AutomationRow;
  return {
    ...recordField(
      ctx.aliasFor?.('automation_logs', a.id) ??
        ctx.aliasFor?.('automation', a.id)
    ),
    automation: shortName(a.name),
    active: a.is_active === true,
    trigger: triggerCode(a.trigger_type),
    channels: a.channel_id ? 'one' : 'all',
    runs: a.execution_count ?? 0,
    minutes_since_last_run: minutesBetween(a.last_executed_at, ctx.now),
    last_runs: ((logs.data ?? []) as LogRow[]).map((l) => ({
      status: l.status,
      created_at: l.created_at,
      error: l.error_message
        ? maskAssistantLimited(l.error_message, FREE_TEXT_MAX)
        : null,
    })),
  };
}

/**
 * get_recent_automation_failures: as últimas 10 execuções `failed` ou
 * `partial` dos últimos 30 dias: nome da automação, gatilho (código), data
 * e mensagem de erro mascarada e cortada. Nunca `contact_id`, passos
 * executados nem payload. Com uma automação aberta na tela, `on_screen` a
 * descreve à parte.
 */
export async function getRecentAutomationFailures(
  ctx: DiagnosticContext
): Promise<DiagnosticResult> {
  const { data, error } = await ctx.db
    .from('automation_logs')
    .select('automation_id, status, trigger_event, error_message, created_at')
    .eq('account_id', ctx.accountId)
    .in('status', ['failed', 'partial'])
    .gte('created_at', daysAgoIso(ctx.now, FAILURE_WINDOW_DAYS))
    .order('created_at', { ascending: false })
    .limit(DIAGNOSTIC_LIST_LIMIT);
  if (error) throw error;
  const logs = (data ?? []) as LogRow[];

  const ids = [...new Set(logs.map((l) => l.automation_id))];
  const names = new Map<string, string | null>();
  if (ids.length > 0) {
    const { data: autos, error: autoErr } = await ctx.db
      .from('automations')
      .select('id, name')
      .eq('account_id', ctx.accountId)
      .in('id', ids);
    if (autoErr) throw autoErr;
    for (const a of (autos ?? []) as { id: string; name: string | null }[]) {
      names.set(a.id, shortName(a.name));
    }
  }

  const ref = ctx.refs?.automation_id;
  const open = ref ? await onScreen(ctx, ref) : undefined;

  return {
    window_days: FAILURE_WINDOW_DAYS,
    ...(open === undefined ? {} : { on_screen: open }),
    failures: logs.map((l) => ({
      ...recordField(ctx.aliasFor?.('automation_logs', l.automation_id)),
      automation: names.get(l.automation_id) ?? null,
      status: l.status,
      trigger: triggerCode(l.trigger_event),
      created_at: l.created_at,
      error: l.error_message
        ? maskAssistantLimited(l.error_message, FREE_TEXT_MAX)
        : null,
    })),
  };
}
