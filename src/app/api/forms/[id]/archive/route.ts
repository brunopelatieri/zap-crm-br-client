// POST /api/forms/[id]/archive — SPEC 085 §4.5 / §7.1 (admin+)
// Arquivar despublica e sai da quota `forms`; mantém respostas e arquivos.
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
        transition: 'archive',
      })
    );
    return NextResponse.json({ form });
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}
