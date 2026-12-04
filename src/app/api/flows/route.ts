import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole } from '@/lib/auth/account';
import {
  flowsReadCtx,
  flowsWriteCtx,
  toFlowsInternalResponse,
} from '@/lib/flows/internal-route';
import { createFlow, listFlows } from '@/lib/flows/service';
import { unwrapWritten } from '@/lib/service/context';

/**
 * GET /api/flows — list the caller's flows.
 * POST /api/flows — create a new (draft) flow, empty or cloned from a
 *                   template (`template_slug`).
 *
 * Available to every authenticated user. The previous per-account
 * beta gate was removed when Flows went to soft-GA; the UI still
 * shows a "Beta" label so users know the surface is young, but the
 * routes themselves are open.
 *
 * The rule lives in `src/lib/flows/service.ts` (SPEC 090 F6), shared
 * with `/api/v1/flows`; this route authenticates and keeps the JSON
 * the dashboard reads.
 */

export async function GET() {
  try {
    const acct = await getCurrentAccount();
    const flows = await listFlows(flowsReadCtx(acct));
    return NextResponse.json({ flows });
  } catch (err) {
    return toFlowsInternalResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    // Creating a flow is a write — the RLS flows_insert policy requires
    // `agent`, but the service runs on the service-role client which
    // bypasses RLS, so the role must be enforced here.
    const acct = await requireRole('agent');
    const body = await request.json().catch(() => null);
    const flow = unwrapWritten(await createFlow(flowsWriteCtx(acct), body));
    return NextResponse.json({ flow }, { status: 201 });
  } catch (err) {
    return toFlowsInternalResponse(err);
  }
}
