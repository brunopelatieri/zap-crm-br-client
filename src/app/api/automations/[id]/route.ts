import { NextResponse } from 'next/server';
import { getCurrentAccount, requireRole } from '@/lib/auth/account';
import {
  automationsInternalCtx,
  toAutomationsInternalResponse,
} from '@/lib/automations/internal-response';
import {
  deleteAutomation,
  getAutomation,
  updateAutomation,
} from '@/lib/automations/service';
import { isServiceError } from '@/lib/service/errors';
import { unwrapWritten } from '@/lib/service/context';

// A regra (inclusive a reativação depois do gatilho da 075) mora em
// `src/lib/automations/service.ts` (SPEC 090 F5). Esta rota autentica, lê
// o corpo e traduz o erro sem mudar o JSON que a UI lê.

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    // Qualquer membro da conta vê (como `automations_select`), não só o
    // autor: abrir a automação da lista não pode dar 404 a um colega.
    const account = await getCurrentAccount();
    const detail = await getAutomation(automationsInternalCtx(account), {
      id,
    });
    return NextResponse.json(detail);
  } catch (err) {
    return toAutomationsInternalResponse(err);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    // Editar é escrita: `automations_update` exige `agent`, mas o serviço
    // grava com service_role, então o papel é conferido aqui.
    const account = await requireRole('agent');

    const body = await request.json().catch(() => null);
    if (!body)
      return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });

    unwrapWritten(
      await updateAutomation(automationsInternalCtx(account), {
        id,
        patch: body,
      })
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toAutomationsInternalResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    // Apagar é escrita: `agent`, pelo mesmo motivo do PATCH.
    const account = await requireRole('agent');
    unwrapWritten(
      await deleteAutomation(automationsInternalCtx(account), { id })
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    // Contrato da UI: apagar o que não existe (ou é de outra conta)
    // sempre respondeu `{ ok: true }`. O serviço diz 404 (a v1 usa);
    // aqui o resultado continua o de antes, sem gravar atividade.
    if (isServiceError(err) && err.code === 'not_found') {
      return NextResponse.json({ ok: true });
    }
    return toAutomationsInternalResponse(err);
  }
}
