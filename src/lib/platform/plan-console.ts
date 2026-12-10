/**
 * Troca de plano pelo console E pela API de plataforma (SPEC 062 §6, F6;
 * SPEC 091 §5.5).
 *
 * Extraída, sem mudar comportamento, de `PUT /api/platform/accounts/[id]/plan`
 * (SPEC 091 F4a): leitura do corpo, `changeAccountPlan` e a linha de
 * `platform_audit_log` (`plan.change`). As duas portas chamam esta
 * função e só mudam o `actor` (`console:<email>` ou `api:<prefixo>`), de
 * modo que "a mesma ação deixa a mesma auditoria" vale por construção.
 *
 * Devolve `status` + `error` (+ `details`) exatamente como a rota do
 * console respondia antes; quem traduz em HTTP é a rota.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import type { AccountPlanStatus } from '@/lib/plans/types';

import { writePlatformAudit } from './audit';
import { changeAccountPlan, type ChangedAccountPlan } from './plan-actions';

export interface PlanPutBody {
  planCode?: unknown;
  status?: unknown;
  limitOverrides?: unknown;
  note?: unknown;
  reason?: unknown;
}

export type PlanChangeOutcome =
  | { ok: true; accountPlan: ChangedAccountPlan }
  | {
      ok: false;
      status: number;
      /** Código estável (a API de plataforma o expõe; o console não). */
      code: string;
      error: string;
      details?: unknown;
    };

export async function changeAccountPlanFromBody(
  db: SupabaseClient,
  input: { accountId: string; actor: string; body: PlanPutBody | null }
): Promise<PlanChangeOutcome> {
  const { accountId, actor, body } = input;
  if (!body) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_body',
      error: 'Invalid request body',
    };
  }

  const overrides =
    body.limitOverrides && typeof body.limitOverrides === 'object'
      ? (body.limitOverrides as Record<string, unknown>)
      : undefined;
  const reason = typeof body.reason === 'string' ? body.reason : null;

  const result = await changeAccountPlan(db, {
    accountId,
    planCode: typeof body.planCode === 'string' ? body.planCode : undefined,
    status:
      typeof body.status === 'string'
        ? (body.status as AccountPlanStatus)
        : undefined,
    limitOverrides: overrides,
    note: typeof body.note === 'string' ? body.note : undefined,
    actor,
    reason,
  });

  if (!result.ok) {
    switch (result.error) {
      case 'invalid_status':
        return {
          ok: false,
          status: 400,
          code: 'invalid_status',
          error: 'Invalid status',
        };
      case 'invalid_overrides':
        return {
          ok: false,
          status: 400,
          code: 'invalid_overrides',
          error: 'Invalid limitOverrides',
          details: result.details,
        };
      case 'account_not_found':
        return {
          ok: false,
          status: 404,
          code: 'account_not_found',
          error: 'Account has no plan assigned',
        };
      case 'plan_not_found':
        return {
          ok: false,
          status: 404,
          code: 'plan_not_found',
          error: 'Plan not found',
        };
      default:
        return {
          ok: false,
          status: 500,
          code: 'update_failed',
          error: 'Failed to update account plan',
        };
    }
  }

  await writePlatformAudit(db, {
    actor,
    action: 'plan.change',
    accountId,
    payload: {
      planCode: body.planCode ?? null,
      status: body.status ?? null,
      limitOverridesChanged: overrides !== undefined,
      reason,
    },
  });

  return { ok: true, accountPlan: result.accountPlan };
}
