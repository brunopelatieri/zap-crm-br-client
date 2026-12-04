// POST /api/forms/[id]/publish — SPEC 085 §4.5 / §7.1 (admin+)
// Roda `validateFormForPublish` no servidor (422 `INVALID_FORM` com a lista de problemas). Só sai de rascunho; edição de formulário já publicado é salva (e validada) pelo PUT.
import { NextResponse } from 'next/server';

import { requireFormsRole } from '@/lib/forms/account-api';
import { toFormsInternalResponse } from '@/lib/forms/internal-response';
import { transitionForm } from '@/lib/forms/service';
import { sessionServiceCtx, unwrapWritten } from '@/lib/service/context';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireFormsRole('admin');
    const { id } = await params;
    const form = unwrapWritten(
      await transitionForm(sessionServiceCtx(ctx), {
        id,
        transition: 'publish',
      })
    );
    return NextResponse.json({ form });
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}
