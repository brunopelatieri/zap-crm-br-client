// ============================================================
// POST /api/forms/[id]/responses/delete — SPEC 085 §7.1 (admin+)
//
//   { ids: string[] }  ou  { all: true }   +   { confirm_name: string }
//
// A confirmação com o NOME do formulário é conferida aqui também (não só
// na UI): apagar é definitivo. A RPC `form_responses_delete` (INVOKER da
// sessão, SECURITY DEFINER no banco, guarda `admin` no corpo) apaga e
// devolve os caminhos dos arquivos; o servidor então remove os objetos do
// bucket `form-uploads` (melhor esforço: o que sobrar a varredura do cron
// recolhe como órfão) e devolve os bytes à quota. O contador mensal de
// respostas NÃO volta (uso do mês é histórico; a recontagem segue as
// linhas que existem).
// ============================================================

import { NextResponse } from 'next/server';

import { requireFormsRole } from '@/lib/forms/account-api';
import { supabaseAdmin } from '@/lib/forms/admin-client';
import { toFormsInternalResponse } from '@/lib/forms/internal-response';
import { deleteFormResponses } from '@/lib/forms/service';
import { sessionServiceCtx } from '@/lib/service/context';

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Ctx) {
  try {
    const ctx = await requireFormsRole('admin');
    const { id } = await params;
    const body = await request.json().catch(() => null);
    const out = await deleteFormResponses(sessionServiceCtx(ctx), {
      id,
      body,
      requireConfirmName: true,
      storageAdmin: supabaseAdmin(),
    });
    return NextResponse.json(out);
  } catch (err) {
    return toFormsInternalResponse(err);
  }
}
