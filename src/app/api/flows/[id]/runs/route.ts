import { NextResponse } from 'next/server';
import { getCurrentAccount } from '@/lib/auth/account';
import {
  flowsReadCtx,
  toFlowsInternalResponse,
} from '@/lib/flows/internal-route';
import { listFlowRuns } from '@/lib/flows/service';

/**
 * GET /api/flows/[id]/runs
 *
 * Newest-first list of flow runs for a single flow, with the event
 * timeline embedded for each. Used by the run-history viewer page
 * (`/flows/[id]/runs`) to give the owner end-to-end visibility into
 * what the bot did with each customer.
 *
 * Runs on the session client: besides the service's account filter,
 * the `flow_runs` RLS (migration 039) still hides runs of conversations
 * the caller cannot access. A flow of another account is 404.
 *
 * Limited to the 50 most recent runs. Pagination can come later; the
 * dashboard surface here is for debugging, not heavy querying.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const acct = await getCurrentAccount();
    return NextResponse.json(await listFlowRuns(flowsReadCtx(acct), { id }));
  } catch (err) {
    return toFlowsInternalResponse(err);
  }
}
