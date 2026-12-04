// ============================================================
// A mídia citada é desta conta? — SPEC 090 Q-20.
//
// Os buckets privados (`chat-media`, `flow-media`, `contact-avatars`)
// guardam os arquivos de TODAS as contas, cada uma na pasta
// `account-<uuid>/`. Com o cliente de sessão, a política de leitura da
// 040 impede assinar a pasta de outra conta. Mas o envio à Meta, o motor
// de fluxos, o fan-out de disparos e a API pública assinam com
// `service_role`, que ignora RLS: sem esta checagem, quem cita o caminho
// de um arquivo de outra conta recebe uma URL assinada dele (o envio leva
// o arquivo para o WhatsApp de quem pediu).
//
// A regra (a mesma da F8 no rascunho de disparo, endurecida):
//
//   • URL externa, mídia recebida (rota-proxy) e ausência de mídia passam:
//     não há assinatura com `service_role` nesses casos.
//   • Objeto nosso: o caminho começa por `account-<conta>/` E é seguro.
//   • Legado de pasta por USUÁRIO (`<uid>/…`: o `flow-media` de 016–020,
//     que a política de leitura da 040 ainda reconhece em `chat-media` e
//     `flow-media`): RECUSADO por padrão desde a SPEC 090 Q-28. Não há como
//     saber de que conta veio o objeto, e aceitá-lo "quando o `<uid>` é
//     membro desta conta" deixava quem mudou de conta assinar arquivos da
//     conta antiga pela nova. O `vn` não tem nenhum objeto nem referência
//     nesse formato (conferido em 2026-12-04). Um fork com mídia antiga
//     liga o comportamento anterior com
//     `MEDIA_ALLOW_LEGACY_USER_FOLDERS=true` (só no servidor: no navegador
//     a variável não existe e o legado segue recusado) até mover os
//     arquivos para `account-<id>/`.
//
// "Seguro" vai além de recusar o segmento `..`. O `storage-js` monta
// `/object/sign/<bucket>/<path>` sem codificar o caminho, e o parser de
// URL do `fetch` (WHATWG) normaliza antes de enviar: `%2e%2e` e `.%2e`
// viram `..`, `\` vira `/`, e tab e quebra de linha somem. Qualquer um
// deles reescreve `account-<minha>/…` para a pasta de outra conta depois
// desta checagem. Por isso o caminho não pode ter `%`, `\`, `?`, `#` nem
// caractere de controle — nenhum caminho que o app grava tem (ver
// `upload-media.ts`, `forms/uploads.ts`, `evolution/avatar.ts`).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { isUuid } from '@/lib/api/uuid';

import { resolveMediaRef } from './media-url';

const UNSAFE_PATH_CHARS = /[\\%?#\u0000-\u001f\u007f]/;

/** O caminho chega ao Storage como está (sem `..`, sem desvio de parser). */
export function isSafeStoragePath(path: string): boolean {
  if (!path || UNSAFE_PATH_CHARS.test(path)) return false;
  return !path.split('/').some((seg) => seg === '.' || seg === '..');
}

/** Caminho seguro dentro da pasta `account-<conta>/`. */
export function storagePathInAccount(path: string, accountId: string): boolean {
  return (
    isSafeStoragePath(path) &&
    path.toLowerCase().startsWith(`account-${accountId.toLowerCase()}/`)
  );
}

/**
 * Legado de pasta por usuário (`<uid>/…`) aceito? Desligado por padrão
 * (SPEC 090 Q-28); `MEDIA_ALLOW_LEGACY_USER_FOLDERS=true` religa.
 */
export function legacyUserFoldersAllowed(): boolean {
  return process.env.MEDIA_ALLOW_LEGACY_USER_FOLDERS === 'true';
}

export type MediaOwnership =
  | { ok: true }
  /** `path` é o caminho do objeto recusado (para a mensagem de erro). */
  | { ok: false; path: string };

/**
 * Confere uma referência de mídia (URL e/ou `media_path`) antes de ela ser
 * assinada com `service_role`. Não assina nada.
 *
 * `db` só é usado no legado de pasta por usuário, quando ligado (lê
 * `profiles`, filtrando a conta). Falha de leitura ali = recusa: na
 * dúvida, não assina.
 */
export async function checkMediaInAccount(
  db: SupabaseClient,
  accountId: string,
  url: string | null | undefined,
  path?: string | null
): Promise<MediaOwnership> {
  const ref = resolveMediaRef(url, path);
  if (ref.kind !== 'storage') return { ok: true };
  if (storagePathInAccount(ref.path, accountId)) return { ok: true };

  if (
    legacyUserFoldersAllowed() &&
    ref.bucket !== 'contact-avatars' &&
    isSafeStoragePath(ref.path)
  ) {
    const [owner, ...rest] = ref.path.split('/');
    if (isUuid(owner) && rest.length > 0) {
      const { data, error } = await db
        .from('profiles')
        .select('user_id')
        .eq('user_id', owner)
        .eq('account_id', accountId)
        .limit(1);
      if (!error && Array.isArray(data) && data.length > 0) return { ok: true };
    }
  }
  return { ok: false, path: ref.path };
}
