import {
  DIAGNOSTIC_LIST_LIMIT,
  FAILURE_WINDOW_DAYS,
  daysAgoIso,
  minutesBetween,
  recordField,
  shortName,
  type DiagnosticContext,
  type DiagnosticResult,
} from './types';

interface FlowRow {
  id: string;
  name: string | null;
  status: string | null;
  trigger_type: string | null;
  channel_id: string | null;
  execution_count: number | null;
  last_executed_at: string | null;
}

interface RunRow {
  flow_id: string;
  status: string | null;
  end_reason: string | null;
  started_at: string | null;
}

const FLOW_COLUMNS =
  'id, name, status, trigger_type, channel_id, execution_count, last_executed_at';
/** Só estado e datas: `vars`, contato e nó atual ficam no banco. */
const RUN_COLUMNS = 'flow_id, status, end_reason, started_at';

const FLOWS_SCAN = 200;
const ON_SCREEN_RUNS = 5;

/** Motivo gravado pelo motor: um código. Qualquer outra coisa vira `other`. */
function reasonCode(v: string | null): string | null {
  if (!v) return null;
  return /^[a-z0-9_:]{1,60}$/.test(v) ? v : 'other';
}

/** O fluxo aberto na tela; null = não achado. */
async function onScreen(ctx: DiagnosticContext, id: string) {
  const [flow, runs] = await Promise.all([
    ctx.db
      .from('flows')
      .select(FLOW_COLUMNS)
      .eq('account_id', ctx.accountId)
      .eq('id', id)
      .maybeSingle(),
    ctx.db
      .from('flow_runs')
      .select(RUN_COLUMNS)
      .eq('account_id', ctx.accountId)
      .eq('flow_id', id)
      .order('started_at', { ascending: false })
      .limit(ON_SCREEN_RUNS),
  ]);
  if (flow.error) throw flow.error;
  if (runs.error) throw runs.error;
  if (!flow.data) return null;
  const f = flow.data as FlowRow;
  return {
    ...recordField(
      ctx.aliasFor?.('flow_runs', f.id) ?? ctx.aliasFor?.('flow', f.id)
    ),
    flow: shortName(f.name),
    status: f.status,
    trigger: f.trigger_type,
    channels: f.channel_id ? 'one' : 'all',
    runs: f.execution_count ?? 0,
    minutes_since_last_run: minutesBetween(f.last_executed_at, ctx.now),
    last_runs: ((runs.data ?? []) as RunRow[]).map((r) => ({
      status: r.status,
      started_at: r.started_at,
      reason: reasonCode(r.end_reason),
    })),
  };
}

/**
 * get_flow_status (SPEC 093 F5, D-4): quantos fluxos por situação, os ativos
 * (nome, gatilho, quando rodaram) e as últimas 10 execuções com falha dos
 * últimos 30 dias, com o motivo em código. Nunca contato, conversa, respostas
 * coletadas (`vars`) nem os eventos da execução, que guardam o texto do
 * cliente. Com um fluxo aberto na tela, `on_screen` o descreve à parte.
 */
export async function getFlowStatus(
  ctx: DiagnosticContext
): Promise<DiagnosticResult> {
  const ref = ctx.refs?.flow_id;
  const [flowsRes, runsRes, open] = await Promise.all([
    ctx.db
      .from('flows')
      .select(FLOW_COLUMNS)
      .eq('account_id', ctx.accountId)
      .order('updated_at', { ascending: false })
      .limit(FLOWS_SCAN),
    ctx.db
      .from('flow_runs')
      .select(RUN_COLUMNS)
      .eq('account_id', ctx.accountId)
      .eq('status', 'failed')
      .gte('started_at', daysAgoIso(ctx.now, FAILURE_WINDOW_DAYS))
      .order('started_at', { ascending: false })
      .limit(DIAGNOSTIC_LIST_LIMIT),
    ref ? onScreen(ctx, ref) : undefined,
  ]);
  if (flowsRes.error) throw flowsRes.error;
  if (runsRes.error) throw runsRes.error;
  const flows = (flowsRes.data ?? []) as FlowRow[];
  const byStatus: Record<string, number> = {};
  for (const f of flows) {
    const s = f.status ?? 'unknown';
    byStatus[s] = (byStatus[s] ?? 0) + 1;
  }
  const names = new Map(flows.map((f) => [f.id, shortName(f.name)]));

  return {
    ...(open === undefined ? {} : { on_screen: open }),
    total: flows.length,
    by_status: byStatus,
    active: flows
      .filter((f) => f.status === 'active')
      .slice(0, DIAGNOSTIC_LIST_LIMIT)
      .map((f) => ({
        ...recordField(ctx.aliasFor?.('flow', f.id)),
        flow: shortName(f.name),
        trigger: f.trigger_type,
        channels: f.channel_id ? 'one' : 'all',
        runs: f.execution_count ?? 0,
        minutes_since_last_run: minutesBetween(f.last_executed_at, ctx.now),
      })),
    window_days: FAILURE_WINDOW_DAYS,
    failures: ((runsRes.data ?? []) as RunRow[]).map((r) => ({
      ...recordField(ctx.aliasFor?.('flow_runs', r.flow_id)),
      flow: names.get(r.flow_id) ?? null,
      started_at: r.started_at,
      reason: reasonCode(r.end_reason),
    })),
  };
}
