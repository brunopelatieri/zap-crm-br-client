// ============================================================
// POST /api/platform/api-keys/[keyId]/revoke — SPEC 091 F4a (A-12)
//
//   Revoga uma chave de plataforma (marca `revoked_at`; a linha fica para
//   a auditoria). Só pelo console, com sessão do proprietário. Idempotente:
//   revogar de novo devolve a chave já revogada, sem auditoria nova.
// ============================================================

import { isUuid } from '@/lib/api/uuid';
import { revokePlatformKey } from '@/lib/platform/api-keys';
import { notFoundResponse, toResponse } from '@/lib/platform/console-result';
import { requirePlatformOwner } from '@/lib/platform/owner';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ keyId: string }> }
) {
  let ownerEmail: string;
  try {
    ownerEmail = (await requirePlatformOwner()).email;
  } catch {
    return notFoundResponse();
  }

  const { keyId } = await params;
  if (!isUuid(keyId)) return notFoundResponse();

  return toResponse(
    await revokePlatformKey(supabaseAdmin(), { keyId, ownerEmail })
  );
}
