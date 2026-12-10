// ============================================================
// PUT /api/platform/accounts/[accountId]/plan — SPEC 062 §6, F6
//
//   Troca plano/status/overrides/ciclo. Chama a MESMA
//   `changeAccountPlan` que `PUT /api/admin/accounts/[id]/plan` chama
//   — é isso que faz "as duas portas produzem eventos idênticos"
//   verdade por construção, não por disciplina de manter duas cópias
//   sincronizadas.
//
//   Diferença das duas portas: aqui o `actor` é sempre
//   `console:<email do proprietário>` (nunca lido do corpo — o
//   navegador não pode alegar ser outra pessoa), e toda troca também
//   grava `platform_audit_log` (§2.5), além de `account_plan_events`.
//
//   SPEC 091 F4a: leitura do corpo, troca e auditoria moram em
//   `changeAccountPlanFromBody` (`src/lib/platform/plan-console.ts`),
//   que `PUT /api/platform/v1/accounts/{id}/plan` também chama. As
//   respostas desta rota não mudaram.
// ============================================================

import { NextResponse } from 'next/server';

import { requirePlatformOwner } from '@/lib/platform/owner';
import { consoleActorTag } from '@/lib/platform/audit';
import {
  changeAccountPlanFromBody,
  type PlanPutBody,
} from '@/lib/platform/plan-console';
import { supabaseAdmin } from '@/lib/supabase/admin';

const NOT_FOUND = NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ accountId: string }> }
) {
  let ownerEmail: string;
  try {
    const ctx = await requirePlatformOwner();
    ownerEmail = ctx.email;
  } catch {
    return NOT_FOUND;
  }

  const { accountId } = await params;
  const body = (await request.json().catch(() => null)) as PlanPutBody | null;
  if (!body) {
    return NextResponse.json(
      { error: 'Invalid request body' },
      { status: 400 }
    );
  }

  const result = await changeAccountPlanFromBody(supabaseAdmin(), {
    accountId,
    actor: consoleActorTag(ownerEmail),
    body,
  });

  if (!result.ok) {
    return NextResponse.json(
      result.details !== undefined
        ? { error: result.error, details: result.details }
        : { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json({ accountPlan: result.accountPlan });
}
