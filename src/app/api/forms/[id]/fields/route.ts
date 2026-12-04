// ============================================================
// PUT /api/forms/[id]/fields — SPEC 085 §7.1 (admin+)
//
// Substitui a lista de blocos numa transação (RPC `form_fields_replace`,
// 097 §9b), mantendo os ids que vierem. Rascunho aceita bloco incompleto;
// formulário PUBLICADO não: a lista nova passa por `validateFormForPublish`
// (422 `INVALID_FORM`) para o link ao vivo nunca ficar quebrado.
// ============================================================

import { NextResponse } from 'next/server';

import { requireFormsRole } from '@/lib/forms/account-api';
import { toFormsInternalResponse } from '@/lib/forms/internal-response';
import { replaceFormFields } from '@/lib/forms/service';
import { sessionServiceCtx, unwrapWritten } from '@/lib/service/context';

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireFormsRole('admin');
    const { id } = await params;
    const body = await request.json().catch(() => null);
    const out = unwrapWritten(
      await replaceFormFields(sessionServiceCtx(ctx), { id, body })
    );
    return NextResponse.json(out);
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}
