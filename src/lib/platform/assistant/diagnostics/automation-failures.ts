import { maskAssistantLimited } from '../mask';
import {
  DIAGNOSTIC_LIST_LIMIT,
  FAILURE_WINDOW_DAYS,
  FREE_TEXT_MAX,
  daysAgoIso,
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

/** Código de gatilho: só `[a-z0-9_]`, ≤ 40 (o resto vira `other`). */
function triggerCode(v: string | null): string | null {
  if (!v) return null;
  return /^[a-z0-9_]{1,40}$/.test(v) ? v : 'other';
}

/**
 * get_recent_automation_failures: as últimas 10 execuções `failed` ou
 * `partial` dos últimos 30 dias: nome da automação, gatilho (código), data
 * e mensagem de erro mascarada e cortada. Nunca `contact_id`, passos
 * executados nem payload.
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

  return {
    window_days: FAILURE_WINDOW_DAYS,
    failures: logs.map((l) => ({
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
