import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole } from '@/lib/auth/account';
import {
  flowsReadCtx,
  flowsWriteCtx,
  toFlowsInternalResponse,
} from '@/lib/flows/internal-route';
import { deleteFlow, getFlow, saveFlow } from '@/lib/flows/service';
import { unwrapWritten } from '@/lib/service/context';

/**
 * GET   /api/flows/[id]  — fetch one flow with its nodes.
 * PUT   /api/flows/[id]  — replace name/trigger/entry/fallback/channel +
 *                          the full node graph (delete-then-insert under
 *                          the hood; not atomic, but the runner is
 *                          resilient to mid-edit reads — node_not_found
 *                          gracefully ends the run).
 * DELETE /api/flows/[id] — hard delete (CASCADE cleans up nodes, runs,
 *                          events).
 *
 * All three require a signed-in member of the flow's account; a flow of
 * another account is 404. Writes require `agent`. Flows is in soft-GA —
 * the beta gate that previously 404'd non-beta accounts is gone.
 *
 * The rule lives in `src/lib/flows/service.ts` (SPEC 090 F6), shared with
 * `/api/v1/flows`. This route does NOT turn on `validateWhenActive`
 * (P-11): the editor may still save an incomplete graph on an active
 * flow, as before.
 */

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const acct = await getCurrentAccount();
    return NextResponse.json(await getFlow(flowsReadCtx(acct), id));
  } catch (err) {
    return toFlowsInternalResponse(err);
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    // Writes require at least `agent` — the RLS flows_update policy
    // demands it, but the service writes with the service-role client,
    // which bypasses RLS, so the role must be enforced here.
    const acct = await requireRole('agent');
    const body = await request.json().catch(() => null);
    const saved = unwrapWritten(
      await saveFlow(flowsWriteCtx(acct), { id, body })
    );
    return NextResponse.json(saved);
  } catch (err) {
    return toFlowsInternalResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    // Writes require at least `agent` — see the PUT handler note.
    const acct = await requireRole('agent');
    await deleteFlow(flowsWriteCtx(acct), id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toFlowsInternalResponse(err);
  }
}
