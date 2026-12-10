// ============================================================
// GET /api/platform/summary — SPEC 062 §6, §7.1
//
//   Números da visão geral do console: contas ativas, bloqueadas,
//   vencendo em 7 dias, vencidas, solicitações abertas e contas em
//   overage. É também a rota que `<RequirePlatformOwner>` usa no
//   cliente para o segundo gate (§7) — qualquer chamador não
//   autorizado recebe 404, nunca 401/403/503 (§2.4): a existência do
//   console não pode ser inferida pelo código de status.
//
//   `service_role`: o console lê ALÉM da própria conta por definição
//   (§1) — nunca RLS com `is_platform_owner()`.
//
//   SPEC 091 F4a: a leitura mora em `loadPlatformSummary`
//   (`src/lib/platform/summary-load.ts`), que
//   `GET /api/platform/v1/summary` também chama. A resposta desta rota
//   não mudou.
// ============================================================

import { NextResponse } from 'next/server';

import { requirePlatformOwner } from '@/lib/platform/owner';
import { loadPlatformSummary } from '@/lib/platform/summary-load';
import { supabaseAdmin } from '@/lib/supabase/admin';

const NOT_FOUND = NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function GET() {
  try {
    await requirePlatformOwner();
  } catch {
    return NOT_FOUND;
  }

  const result = await loadPlatformSummary(supabaseAdmin());
  if (!result.ok) {
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }

  return NextResponse.json({
    quotasEnforced: result.quotasEnforced,
    summary: result.summary,
  });
}
