// ============================================================
// GET/POST /api/platform/api-keys — SPEC 091 F4a (A-12)
//
//   Chaves de API de plataforma, geridas SÓ pelo console, com sessão do
//   proprietário (`requirePlatformOwner()` → 404 para qualquer outro
//   chamador). Nenhuma chave cria ou revoga chave: esta rota não aceita
//   `Authorization: Bearer`, só a sessão.
//
//   GET  → lista (nunca o hash nem o segredo).
//   POST → { name, scopes } cria e devolve `{ key, secret }`; o segredo
//          só aparece nesta resposta, nunca mais.
// ============================================================

import { createPlatformKey, listPlatformKeys } from '@/lib/platform/api-keys';
import { notFoundResponse, toResponse } from '@/lib/platform/console-result';
import { requirePlatformOwner } from '@/lib/platform/owner';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function GET() {
  try {
    await requirePlatformOwner();
  } catch {
    return notFoundResponse();
  }
  return toResponse(await listPlatformKeys(supabaseAdmin()));
}

export async function POST(request: Request) {
  let owner: { email: string; userId: string };
  try {
    owner = await requirePlatformOwner();
  } catch {
    return notFoundResponse();
  }

  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;

  const response = toResponse(
    await createPlatformKey(supabaseAdmin(), { owner, body })
  );
  // O segredo vai nesta resposta: nenhum cache intermediário a guarda.
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
