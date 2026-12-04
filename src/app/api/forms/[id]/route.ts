// ============================================================
// GET/PUT/DELETE /api/forms/[id] — SPEC 085 §7.1 (admin+)
//
//   GET     formulário + blocos + URLs assinadas da mídia (prévia).
//   PUT     salva o RASCUNHO (nome, slug, tema, configurações, faixas…) sem
//           validar publicação — exceto num formulário JÁ PUBLICADO, onde
//           salvar algo que `validateFormForPublish` recusa derrubaria a
//           página ao vivo: aí a mesma validação do publish vale (422).
//   DELETE  só sem respostas e fora do ar (`FORM_HAS_RESPONSES` / `INVALID_STATE`):
//           a FK `form_responses.form_id` é CASCADE, então apagar com uma
//           resposta chegando no meio apagaria o lead junto.
// ============================================================

import { NextResponse } from 'next/server';

import {
  collectMediaPaths,
  isTurnstileConfigured,
  requireFormsRole,
  signMediaPaths,
} from '@/lib/forms/account-api';
import { toFormsInternalResponse } from '@/lib/forms/internal-response';
import { isFormLinkConfigured } from '@/lib/forms/link-token';
import { deleteForm, getForm, updateForm } from '@/lib/forms/service';
import { sessionServiceCtx, unwrapWritten } from '@/lib/service/context';

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  try {
    const ctx = await requireFormsRole('admin');
    const { id } = await params;
    const { form, fields } = await getForm(sessionServiceCtx(ctx), { id });
    const mediaUrls = await signMediaPaths(
      ctx.supabase,
      collectMediaPaths(form, fields)
    );

    return NextResponse.json({
      form,
      fields,
      media_urls: mediaUrls,
      capabilities: {
        link_token: isFormLinkConfigured(),
        turnstile: isTurnstileConfigured(),
      },
    });
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}

export async function PUT(request: Request, { params }: Ctx) {
  try {
    const ctx = await requireFormsRole('admin');
    const { id } = await params;
    const body = await request.json().catch(() => null);
    const form = unwrapWritten(
      await updateForm(sessionServiceCtx(ctx), { id, body })
    );
    return NextResponse.json({ form });
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    const ctx = await requireFormsRole('admin');
    const { id } = await params;
    await deleteForm(sessionServiceCtx(ctx), { id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}
