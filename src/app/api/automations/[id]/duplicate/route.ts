import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth/account';
import {
  automationsInternalCtx,
  toAutomationsInternalResponse,
} from '@/lib/automations/internal-response';
import { duplicateAutomation } from '@/lib/automations/service';
import { unwrapWritten } from '@/lib/service/context';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    // Duplicar cria uma linha: `agent` (o serviço grava com service_role,
    // que ignora o `automations_insert` da RLS). Qualquer colega duplica
    // a automação de outro da mesma conta.
    const account = await requireRole('agent');
    const copy = unwrapWritten(
      await duplicateAutomation(automationsInternalCtx(account), { id })
    );
    return NextResponse.json({ automation: copy }, { status: 201 });
  } catch (err) {
    return toAutomationsInternalResponse(err);
  }
}
