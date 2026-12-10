// ============================================================
// GET /api/platform/accounts — SPEC 062 §6, §7.2
//
//   Lista paginada + filtros (`q`, `plan`, `status`, `blocked`,
//   `expiringInDays`, `expired`, `overage`) — a consulta agregada por
//   trás de `/admin/accounts`. `service_role`, atrás de
//   `requirePlatformOwner()` — 404 para qualquer chamador não
//   autorizado (§2.4), nunca 401/403.
//
//   SPEC 091 F4a: os filtros saem de `parseAccountListQuery`, que
//   `GET /api/platform/v1/accounts` também usa. Resposta inalterada.
// ============================================================

import { NextResponse } from 'next/server';

import { requirePlatformOwner } from '@/lib/platform/owner';
import { listAccounts } from '@/lib/platform/accounts';
import { parseAccountListQuery } from '@/lib/platform/account-list-query';
import { supabaseAdmin } from '@/lib/supabase/admin';

const NOT_FOUND = NextResponse.json({ error: 'Not found' }, { status: 404 });

export async function GET(request: Request) {
  try {
    await requirePlatformOwner();
  } catch {
    return NOT_FOUND;
  }

  const parsed = parseAccountListQuery(new URL(request.url).searchParams);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const result = await listAccounts(supabaseAdmin(), parsed.filters);
    return NextResponse.json(result);
  } catch (err) {
    console.error('[GET /api/platform/accounts] listAccounts error:', err);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
