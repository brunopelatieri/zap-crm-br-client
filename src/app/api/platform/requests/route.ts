// ============================================================
// GET/PATCH /api/platform/requests — SPEC 062 §6, F6
//
//   Solicitações de plano sob medida (D-8/D-9 do PRD 059) — o mesmo
//   fluxo de `/api/admin/plan-requests`, agora atrás de sessão do
//   proprietário. 'approved' aplica a troca via `changeAccountPlan`
//   (a mesma função que a porta admin e a rota de plano do console já
//   chamam — nenhuma cópia nova de "UPDATE account_plans + INSERT
//   account_plan_events" nasce aqui); 'rejected' só marca e explica.
//
//   SPEC 091 F4a: a leitura e a resolução moram em
//   `src/lib/platform/requests-console.ts`, que `/api/platform/v1/requests`
//   também chama. As respostas desta rota não mudaram.
// ============================================================

import { NextResponse } from 'next/server';

import { requirePlatformOwner } from '@/lib/platform/owner';
import { consoleActorTag } from '@/lib/platform/audit';
import {
  listPlanRequests,
  parseDecision,
  resolvePlanRequest,
} from '@/lib/platform/requests-console';
import { supabaseAdmin } from '@/lib/supabase/admin';

const NOT_FOUND = NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function GET(request: Request) {
  try {
    await requirePlatformOwner();
  } catch {
    return NOT_FOUND;
  }

  const url = new URL(request.url);
  const status = url.searchParams.get('status') ?? 'pending';

  const result = await listPlanRequests(supabaseAdmin(), status);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }
  return NextResponse.json({ requests: result.requests });
}

interface PatchBody {
  id?: unknown;
  decision?: unknown;
  note?: unknown;
}

export async function PATCH(request: Request) {
  let ownerEmail: string;
  try {
    const ctx = await requirePlatformOwner();
    ownerEmail = ctx.email;
  } catch {
    return NOT_FOUND;
  }

  const body = (await request.json().catch(() => null)) as PatchBody | null;
  const parsed = parseDecision(body);
  if (!body || typeof body.id !== 'string' || !parsed) {
    return NextResponse.json(
      { error: "'id' and 'decision' ('approved'|'rejected') are required" },
      { status: 400 }
    );
  }

  const result = await resolvePlanRequest(supabaseAdmin(), {
    id: body.id,
    decision: parsed.decision,
    note: parsed.note,
    actor: consoleActorTag(ownerEmail),
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }

  return NextResponse.json({ request: result.request });
}
