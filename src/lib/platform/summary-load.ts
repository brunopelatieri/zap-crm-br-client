/**
 * Leitura da visão geral do console (SPEC 062 §6, §7.1).
 *
 * Extraída, sem mudar comportamento, de `GET /api/platform/summary`
 * (SPEC 091 F4a), que `GET /api/platform/v1/summary` também chama. A
 * soma continua pura em `summary.ts`; aqui fica a ida ao banco.
 *
 * Simplificação herdada (F3 da SPEC 062): "contas em overage" considera
 * só a quota `contacts`, a única persistida em `account_usage_counters`.
 * Refazer `getAccountPlan` para TODAS as contas seria uma consulta por
 * conta, o que §7.2 proíbe.
 *
 * `db` é `service_role`: o chamador já passou por `requirePlatformOwner()`
 * ou `requirePlatformApiKey()`.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import type { AccountPlanStatus } from '@/lib/plans/types';

import {
  computePlatformSummary,
  type AccountSummaryRow,
  type PlatformSummary,
} from './summary';

export type LoadSummaryResult =
  | { ok: true; quotasEnforced: boolean; summary: PlatformSummary }
  | { ok: false };

export async function loadPlatformSummary(
  db: SupabaseClient,
  now: Date = new Date()
): Promise<LoadSummaryResult> {
  const [
    { data: rows, error: rowsErr },
    { count: pendingCount },
    { data: settingsRow },
  ] = await Promise.all([
    db
      .from('account_plans')
      .select(
        'account_id, status, current_period_end, accounts:account_id (blocked_at), plans:plan_id (limits)'
      ),
    db
      .from('plan_change_requests')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending'),
    db.from('platform_settings').select('quotas_enforced').maybeSingle(),
  ]);

  if (rowsErr) {
    console.error('[platform/summary] account_plans fetch error:', rowsErr);
    return { ok: false };
  }

  const quotasEnforced = settingsRow?.quotas_enforced ?? false;
  const accountIds = (rows ?? []).map((r) => r.account_id);

  const { data: counters } = await db
    .from('account_usage_counters')
    .select('account_id, value')
    .eq('metric', 'contacts')
    .in(
      'account_id',
      // `in()` com array vazio gera SQL inválido em algumas versões do
      // client — placeholder inofensivo (nenhuma conta real usa este
      // uuid) quando não há contas.
      accountIds.length > 0
        ? accountIds
        : ['00000000-0000-0000-0000-000000000000']
    );

  const usedByAccount = new Map<string, number>(
    (counters ?? []).map((c) => [c.account_id as string, c.value as number])
  );

  const summaryRows: AccountSummaryRow[] = (rows ?? []).map((row) => {
    const account = row.accounts as unknown as {
      blocked_at: string | null;
    } | null;
    const plan = row.plans as unknown as {
      limits: Record<string, number>;
    } | null;
    const contactsLimit = plan?.limits?.contacts;
    const used = usedByAccount.get(row.account_id as string) ?? 0;
    const isOverage =
      quotasEnforced &&
      typeof contactsLimit === 'number' &&
      used > contactsLimit;

    return {
      accountId: row.account_id as string,
      blockedAt: account?.blocked_at ?? null,
      status: row.status as AccountPlanStatus,
      currentPeriodEnd: row.current_period_end as string | null,
      isOverage,
    };
  });

  return {
    ok: true,
    quotasEnforced,
    summary: computePlatformSummary(summaryRows, pendingCount ?? 0, now),
  };
}
