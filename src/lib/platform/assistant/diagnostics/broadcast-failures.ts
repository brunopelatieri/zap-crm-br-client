import { maskAssistantLimited } from '../mask';
import {
  DIAGNOSTIC_LIST_LIMIT,
  FAILURE_WINDOW_DAYS,
  FREE_TEXT_MAX,
  daysAgoIso,
  recordField,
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
  scheduled_at: string | null;
  source: string | null;
}

const COLUMNS =
  'id, name, status, created_at, scheduled_at, source, total_recipients, sent_count, delivered_count, failed_count';

/** As mensagens de erro mais comuns, mascaradas, com a contagem. */
async function topErrors(
  ctx: DiagnosticContext,
  broadcastId: string
): Promise<{ message: string; count: number }[]> {
  const { data, error } = await ctx.db
    .from('broadcast_recipients')
    .select('error_message')
    .eq('broadcast_id', broadcastId)
    .eq('status', 'failed')
    .limit(FAILED_RECIPIENTS_SCAN);
  if (error) throw error;
  const counts = new Map<string, number>();
  for (const r of (data ?? []) as { error_message: string | null }[]) {
    const msg = r.error_message
      ? maskAssistantLimited(r.error_message, FREE_TEXT_MAX)
      : 'unknown_error';
    counts.set(msg, (counts.get(msg) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, ERRORS_PER_BROADCAST)
    .map(([message, count]) => ({ message, count }));
}

async function describe(ctx: DiagnosticContext, b: BroadcastRow) {
  return {
    ...recordField(ctx.aliasFor?.('broadcast', b.id)),
    name: shortName(b.name),
    status: b.status,
    created_at: b.created_at,
    total_recipients: b.total_recipients ?? 0,
    sent: b.sent_count ?? 0,
    delivered: b.delivered_count ?? 0,
    failed: b.failed_count ?? 0,
    top_errors: await topErrors(ctx, b.id),
  };
}

/** O disparo aberto na tela, de qualquer data e situação; null = não achado. */
async function onScreen(ctx: DiagnosticContext, id: string) {
  const { data, error } = await ctx.db
    .from('broadcasts')
    .select(COLUMNS)
    .eq('account_id', ctx.accountId)
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const b = data as BroadcastRow;
  return {
    ...(await describe(ctx, b)),
    scheduled_at: b.scheduled_at,
    source: b.source ?? 'dashboard',
  };
}

/**
 * get_recent_broadcast_failures: os últimos 10 disparos dos últimos 30
 * dias com falha (estado `failed` ou destinatário com falha), com os
 * contadores e até 5 mensagens de erro agregadas (mascaradas, cortadas)
 * com a contagem de cada uma. Nunca contato, telefone, `contact_id` nem
 * corpo da mensagem. O `id` do disparo é usado só na consulta, não sai. Com
 * um disparo aberto na tela, `on_screen` o descreve à parte.
 */
export async function getRecentBroadcastFailures(
  ctx: DiagnosticContext
): Promise<DiagnosticResult> {
  const { data, error } = await ctx.db
    .from('broadcasts')
    .select(COLUMNS)
    .eq('account_id', ctx.accountId)
    .gte('created_at', daysAgoIso(ctx.now, FAILURE_WINDOW_DAYS))
    .or('status.eq.failed,failed_count.gt.0')
    .order('created_at', { ascending: false })
    .limit(DIAGNOSTIC_LIST_LIMIT);
  if (error) throw error;
  const rows = (data ?? []) as BroadcastRow[];

  const ref = ctx.refs?.broadcast_id;
  const [open, broadcasts] = await Promise.all([
    ref ? onScreen(ctx, ref) : undefined,
    Promise.all(rows.filter((b) => b.id !== ref).map((b) => describe(ctx, b))),
  ]);

  return {
    window_days: FAILURE_WINDOW_DAYS,
    ...(open === undefined ? {} : { on_screen: open }),
    broadcasts,
  };
}
