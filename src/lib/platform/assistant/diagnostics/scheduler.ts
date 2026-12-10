import {
  minutesBetween,
  type DiagnosticContext,
  type DiagnosticResult,
} from './types';

/** Disparo agendado vencido há mais que isto conta como atrasado. */
export const OVERDUE_GRACE_MINUTES = 10;
/** Disparo em `sending` sem atualização há mais que isto conta como parado. */
export const STUCK_SENDING_MINUTES = 30;

interface BroadcastRow {
  scheduled_at: string | null;
  updated_at: string | null;
}

/**
 * get_scheduler_status: o que deveria ter saído e não saiu. A sessão não lê
 * as tabelas do cron (só service role), então a saúde do agendador em si
 * não aparece — decisão 6 do controle: só itens vencidos.
 *   - disparos `scheduled` vencidos há > 10 min (quantos; idade do mais
 *     antigo);
 *   - disparos `sending` sem atualização há > 30 min;
 *   - próximos disparos agendados (quantos; minutos até o primeiro);
 *   - automações `time_based` ativas (quantas).
 * `verdict`: `ok` ou `overdue_items` (código, o modelo explica).
 */
export async function getSchedulerStatus(
  ctx: DiagnosticContext
): Promise<DiagnosticResult> {
  const nowIso = ctx.now.toISOString();
  const overdueCut = new Date(
    ctx.now.getTime() - OVERDUE_GRACE_MINUTES * 60_000
  ).toISOString();
  const stuckCut = new Date(
    ctx.now.getTime() - STUCK_SENDING_MINUTES * 60_000
  ).toISOString();

  const [overdue, stuck, upcoming, timeBased] = await Promise.all([
    ctx.db
      .from('broadcasts')
      .select('scheduled_at, updated_at', { count: 'exact' })
      .eq('account_id', ctx.accountId)
      .eq('status', 'scheduled')
      .lt('scheduled_at', overdueCut)
      .order('scheduled_at', { ascending: true })
      .limit(1),
    ctx.db
      .from('broadcasts')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', ctx.accountId)
      .eq('status', 'sending')
      .lt('updated_at', stuckCut),
    ctx.db
      .from('broadcasts')
      .select('scheduled_at, updated_at', { count: 'exact' })
      .eq('account_id', ctx.accountId)
      .eq('status', 'scheduled')
      .gte('scheduled_at', nowIso)
      .order('scheduled_at', { ascending: true })
      .limit(1),
    ctx.db
      .from('automations')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', ctx.accountId)
      .eq('trigger_type', 'time_based')
      .eq('is_active', true),
  ]);
  for (const r of [overdue, stuck, upcoming, timeBased]) {
    if (r.error) throw r.error;
  }

  const oldest = ((overdue.data ?? []) as BroadcastRow[])[0];
  const next = ((upcoming.data ?? []) as BroadcastRow[])[0];
  const overdueCount = overdue.count ?? 0;
  const stuckCount = stuck.count ?? 0;
  const minutesToNext = next?.scheduled_at
    ? Math.max(
        0,
        Math.round((Date.parse(next.scheduled_at) - ctx.now.getTime()) / 60_000)
      )
    : null;

  return {
    verdict: overdueCount > 0 || stuckCount > 0 ? 'overdue_items' : 'ok',
    overdue_scheduled_broadcasts: overdueCount,
    oldest_overdue_minutes: oldest
      ? minutesBetween(oldest.scheduled_at, ctx.now)
      : null,
    stuck_sending_broadcasts: stuckCount,
    upcoming_scheduled_broadcasts: upcoming.count ?? 0,
    minutes_to_next_broadcast: minutesToNext,
    active_time_based_automations: timeBased.count ?? 0,
    note: 'scheduler_health_not_visible_to_account',
  };
}
