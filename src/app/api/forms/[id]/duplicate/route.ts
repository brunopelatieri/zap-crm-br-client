// ============================================================
// POST /api/forms/[id]/duplicate — SPEC 085 §4.3 / §7.1 (admin+)
//
// Copia tema, configurações, faixas e blocos para um formulário NOVO em
// rascunho (slug novo, sem respostas, versão 1). Conta na quota `forms`
// como qualquer criação (`QUOTA_EXCEEDED` → 409). Corpo opcional
// `{ name }`; sem ele, `"<nome> (copy)"` — a UI manda o nome já traduzido.
// ============================================================

import { NextResponse } from 'next/server';

import { requireFormsRole } from '@/lib/forms/account-api';
import { toFormsInternalResponse } from '@/lib/forms/internal-response';
import { duplicateForm } from '@/lib/forms/service';
import { sessionServiceCtx, unwrapWritten } from '@/lib/service/context';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireFormsRole('admin');
    const { id } = await params;
    const body = await request.json().catch(() => null);
    const out = unwrapWritten(
      await duplicateForm(sessionServiceCtx(ctx), { id, body })
    );
    return NextResponse.json(out, { status: 201 });
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}
