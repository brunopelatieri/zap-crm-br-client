/**
 * Solicitações de plano sob medida pelo console E pela API de plataforma
 * (SPEC 062 §6, F6; SPEC 091 §5.5).
 *
 * Extraído, sem mudar comportamento, de `GET/PATCH /api/platform/requests`
 * (SPEC 091 F4a). 'approved' aplica a troca via `changeAccountPlan` (a
 * mesma função das outras portas); 'rejected' só marca e explica. As
 * duas portas mudam só o `actor`.
 *
 * Os textos de erro são os que a rota do console já devolvia.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { writePlatformAudit } from './audit';
import { changeAccountPlan } from './plan-actions';

const REQUEST_COLUMNS =
  'id, account_id, requested_plan_id, requested_by, status, message, resolved_at, resolved_note, created_at, plans:requested_plan_id (code, name), accounts:account_id (name)';

export type RequestsFailure = {
  ok: false;
  status: number;
  code: string;
  error: string;
};

export async function listPlanRequests(
  db: SupabaseClient,
  status: string
): Promise<{ ok: true; requests: unknown[] } | RequestsFailure> {
  let query = db
    .from('plan_change_requests')
    .select(REQUEST_COLUMNS)
    .order('created_at', { ascending: false });

  if (status !== 'all') query = query.eq('status', status);

  const { data, error } = await query;
  if (error) {
    console.error('[platform/requests] fetch error:', error);
    return {
      ok: false,
      status: 500,
      code: 'read_failed',
      error: 'Failed to load plan requests',
    };
  }
  return { ok: true, requests: data ?? [] };
}

export interface PlanRequestRow {
  id: string;
  account_id: string;
  requested_plan_id: string;
  status: string;
  accounts: { name: string } | null;
  plans: { code: string; name: string } | null;
}

/** Uma solicitação (com o nome da conta e o plano pedido), ou `null`. */
export async function getPlanRequest(
  db: SupabaseClient,
  id: string
): Promise<{ ok: true; request: PlanRequestRow | null } | RequestsFailure> {
  const { data, error } = await db
    .from('plan_change_requests')
    .select(REQUEST_COLUMNS)
    .eq('id', id)
    .maybeSingle();
  if (error) {
    console.error('[platform/requests] read error:', error);
    return {
      ok: false,
      status: 500,
      code: 'read_failed',
      error: 'Failed to load plan request',
    };
  }
  return { ok: true, request: (data as unknown as PlanRequestRow) ?? null };
}

export type PlanRequestDecision = 'approved' | 'rejected';

/** Corpo do PATCH: `decision` obrigatório, `note` opcional. Puro. */
export function parseDecision(
  body: {
    decision?: unknown;
    note?: unknown;
  } | null
): { decision: PlanRequestDecision; note: string | null } | null {
  if (!body) return null;
  if (body.decision !== 'approved' && body.decision !== 'rejected') return null;
  return {
    decision: body.decision,
    note: typeof body.note === 'string' ? body.note : null,
  };
}

export interface ResolvedPlanRequest {
  id: string;
  status: string;
  resolved_at: string;
  resolved_note: string | null;
}

export async function resolvePlanRequest(
  db: SupabaseClient,
  input: {
    id: string;
    decision: PlanRequestDecision;
    note: string | null;
    actor: string;
  }
): Promise<{ ok: true; request: ResolvedPlanRequest } | RequestsFailure> {
  const { id, decision, note, actor } = input;
  const nowIso = new Date().toISOString();

  const { data: reqRow, error: reqErr } = await db
    .from('plan_change_requests')
    .select('id, account_id, requested_plan_id, status')
    .eq('id', id)
    .maybeSingle();

  if (reqErr || !reqRow) {
    return {
      ok: false,
      status: 404,
      code: 'request_not_found',
      error: 'Plan request not found',
    };
  }
  if (reqRow.status !== 'pending') {
    return {
      ok: false,
      status: 409,
      code: 'request_already_resolved',
      error: `Request is already '${reqRow.status}'`,
    };
  }

  if (decision === 'approved') {
    const { data: plan } = await db
      .from('plans')
      .select('id, code')
      .eq('id', reqRow.requested_plan_id)
      .maybeSingle();
    if (!plan) {
      return {
        ok: false,
        status: 404,
        code: 'plan_not_found',
        error: 'Requested plan no longer exists',
      };
    }

    const result = await changeAccountPlan(db, {
      accountId: reqRow.account_id,
      planCode: plan.code,
      status: 'active',
      actor,
      reason: note ?? `Approved plan request ${reqRow.id}`,
    });

    if (!result.ok) {
      if (result.error === 'account_not_found') {
        return {
          ok: false,
          status: 404,
          code: 'account_not_found',
          error: 'Account has no plan assigned',
        };
      }
      console.error(
        '[platform/requests] changeAccountPlan failed:',
        result.error,
        result.details
      );
      return {
        ok: false,
        status: 500,
        code: 'update_failed',
        error: 'Failed to apply plan change',
      };
    }
  }

  const { data: resolved, error: resolveErr } = await db
    .from('plan_change_requests')
    .update({
      status: decision,
      resolved_at: nowIso,
      resolved_note: note,
    })
    .eq('id', id)
    .select('id, status, resolved_at, resolved_note')
    .single();

  if (resolveErr || !resolved) {
    console.error('[platform/requests] resolve error:', resolveErr);
    return {
      ok: false,
      status: 500,
      code: 'update_failed',
      error: 'Failed to resolve plan request',
    };
  }

  await writePlatformAudit(db, {
    actor,
    action:
      decision === 'approved' ? 'plan.request.approve' : 'plan.request.reject',
    accountId: reqRow.account_id,
    payload: { requestId: reqRow.id, note },
  });

  return { ok: true, request: resolved as ResolvedPlanRequest };
}
