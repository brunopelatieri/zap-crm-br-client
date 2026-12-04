// POST /api/forms/[id]/restore — SPEC 085 §4.5 / §7.1 (admin+)
// Restaurar volta a rascunho e CHECA a quota `forms` (trigger → 409 `QUOTA_EXCEEDED`).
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
        transition: 'restore',
      })
    );
    return NextResponse.json({ form });
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}
