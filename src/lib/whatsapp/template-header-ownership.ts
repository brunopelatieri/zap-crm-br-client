// ============================================================
// Mídia de cabeçalho de template é desta conta? — SPEC 090 Q-25.
//
// As rotas de template do painel (`/api/whatsapp/templates/submit` e o
// `PATCH` de `/api/whatsapp/templates/[id]`) gravam `header_media_url` em
// `message_templates`. Quem envia o template depois (automações, fluxos,
// disparos, inbox, API pública) assina essa URL com `service_role`, que
// ignora a RLS do Storage. Desde a Q-20 o envio recusa arquivo de outra
// conta, mas a rota ainda gravava o caminho, e o template ficava quebrado
// para sempre. Aqui a recusa vem na gravação, com a mesma regra
// (`checkMediaInAccount`: prefixo `account-<conta>/`, caminho seguro, e o
// legado `<uid>/` de membro da conta).
//
// URL externa (colada pelo usuário) passa intocada: não há assinatura.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { checkMediaInAccount } from '@/lib/storage/media-ownership';

/** `code` do 400 (a UI traduz por ele; a mensagem de `/api/**` é em inglês). */
export const HEADER_MEDIA_NOT_IN_ACCOUNT_CODE = 'header_media_not_in_account';

export const HEADER_MEDIA_NOT_IN_ACCOUNT_MESSAGE =
  'The header media is not a file of this account. Upload the file again.';

/**
 * `true` quando o `header_media_url` pode ser gravado: ausente, URL
 * externa, ou arquivo de um bucket nosso dentro desta conta.
 *
 * Confere o valor como veio E sem espaços nas pontas: o `new URL()` do
 * validador aceita espaço em volta, e um valor que só vira caminho nosso
 * depois do `trim()` não pode escapar da checagem.
 */
export async function headerMediaInAccount(
  db: SupabaseClient,
  accountId: string,
  headerMediaUrl: unknown
): Promise<boolean> {
  if (typeof headerMediaUrl !== 'string' || headerMediaUrl.trim() === '') {
    return true;
  }
  const candidates = new Set([headerMediaUrl, headerMediaUrl.trim()]);
  for (const url of candidates) {
    const own = await checkMediaInAccount(db, accountId, url);
    if (!own.ok) return false;
  }
  return true;
}
