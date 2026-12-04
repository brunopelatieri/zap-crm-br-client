import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole } from '@/lib/auth/account';
import {
  automationsInternalCtx,
  toAutomationsInternalResponse,
} from '@/lib/automations/internal-response';
import { createAutomation, listAutomations } from '@/lib/automations/service';
import { unwrapWritten } from '@/lib/service/context';

// A regra mora em `src/lib/automations/service.ts` (SPEC 090 F5); esta
// rota autentica, lê o corpo e traduz o erro sem mudar o JSON da UI.

export async function GET() {
  try {
    const account = await getCurrentAccount();
    // Cliente de sessão (RLS), como antes, e o serviço filtra a conta.
    const automations = await listAutomations(
      automationsInternalCtx(account, account.supabase)
    );
    return NextResponse.json({ automations });
  } catch (err) {
    return toAutomationsInternalResponse(err);
  }
}

export async function POST(request: Request) {
  // Creating an automation is a write — the RLS automations_insert policy
  // requires `agent`, but the service inserts via the service-role client
  // which bypasses RLS, so the role must be enforced here.
  try {
    const account = await requireRole('agent');

    const body = await request.json().catch(() => null);
    if (!body)
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });

    const outcome = await createAutomation(
      automationsInternalCtx(account),
      body
    );
    return NextResponse.json(
      { automation: unwrapWritten(outcome) },
      { status: 201 }
    );
  } catch (err) {
    return toAutomationsInternalResponse(err);
  }
}
