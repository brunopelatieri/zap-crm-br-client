import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/account';
import {
  flowsWriteCtx,
  toFlowsInternalResponse,
} from '@/lib/flows/internal-route';
import { setFlowStatus } from '@/lib/flows/service';
import { unwrapWritten } from '@/lib/service/context';

/**
 * POST /api/flows/[id]/activate
 *
 * Body: { status: 'draft' | 'active' | 'archived' }
 *
 * Activating runs the full validator (graph + channel scope) and refuses
 * on any 'error' severity issue (422 with the full issue list, so the
 * builder can highlight each problem). Drafts and archives are
 * unconditional — users need to be able to save broken work-in-progress
 * and pause flows without first fixing them.
 *
 * Returns the updated flow on success. The rule lives in
 * `src/lib/flows/service.ts` (SPEC 090 F6).
 */

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    // Changing status is a write — the RLS flows_update policy requires
    // `agent`, but the service writes with the service-role client, so
    // enforce the role here.
    const acct = await requireRole('agent');
    const body = (await request.json().catch(() => null)) as {
      status?: unknown;
    } | null;
    const flow = unwrapWritten(
      await setFlowStatus(flowsWriteCtx(acct), { id, status: body?.status })
    );
    return NextResponse.json({ flow });
  } catch (err) {
    return toFlowsInternalResponse(err);
  }
}
