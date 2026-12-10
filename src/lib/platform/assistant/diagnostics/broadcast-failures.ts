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

/** Erros agregados por disparo. */
export const ERRORS_PER_BROADCAST = 5;
/** Destinatários com falha lidos por disparo (só a mensagem de erro). */
const FAILED_RECIPIENTS_SCAN = 200;

interface BroadcastRow {
  id: string;
  name: string | null;
  status: string | null;
  created_at: string | null;
  total_recipients: number | null;
  sent_count: number | null;
  delivered_count: number | null;
  failed_count: number | null;
}

/**
 * get_recent_broadcast_failures: os últimos 10 disparos dos últimos 30
 * dias com falha (estado `failed` ou destinatário com falha), com os
 * contadores e até 5 mensagens de erro agregadas (mascaradas, cortadas)
 * com a contagem de cada uma. Nunca contato, telefone, `contact_id` nem
 * corpo da mensagem. O `id` do disparo é usado só na consulta, não sai.
 */
export async function getRecentBroadcastFailures(
  ctx: DiagnosticContext
): Promise<DiagnosticResult> {
  const { data, error } = await ctx.db
    .from('broadcasts')
    .select(
      'id, name, status, created_at, total_recipients, sent_count, delivered_count, failed_count'
    )
    .eq('account_id', ctx.accountId)
    .gte('created_at', daysAgoIso(ctx.now, FAILURE_WINDOW_DAYS))
    .or('status.eq.failed,failed_count.gt.0')
    .order('created_at', { ascending: false })
    .limit(DIAGNOSTIC_LIST_LIMIT);
  if (error) throw error;
  const rows = (data ?? []) as BroadcastRow[];

  const broadcasts = await Promise.all(
    rows.map(async (b) => {
      const { data: recs, error: recErr } = await ctx.db
        .from('broadcast_recipients')
        .select('error_message')
        .eq('broadcast_id', b.id)
        .eq('status', 'failed')
        .limit(FAILED_RECIPIENTS_SCAN);
      if (recErr) throw recErr;
      const counts = new Map<string, number>();
      for (const r of (recs ?? []) as { error_message: string | null }[]) {
        const msg = r.error_message
          ? maskAssistantLimited(r.error_message, FREE_TEXT_MAX)
          : 'unknown_error';
        counts.set(msg, (counts.get(msg) ?? 0) + 1);
      }
      const errors = [...counts.entries()]
        .sort((a, b2) => b2[1] - a[1])
        .slice(0, ERRORS_PER_BROADCAST)
        .map(([message, count]) => ({ message, count }));
      return {
        name: shortName(b.name),
        status: b.status,
        created_at: b.created_at,
        total_recipients: b.total_recipients ?? 0,
        sent: b.sent_count ?? 0,
        delivered: b.delivered_count ?? 0,
        failed: b.failed_count ?? 0,
        top_errors: errors,
      };
    })
  );

  return { window_days: FAILURE_WINDOW_DAYS, broadcasts };
}
