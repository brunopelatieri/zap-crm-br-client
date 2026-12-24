/**
 * Quando o nome de um contato conta como VAZIO.
 *
 * A API, o webhook e a mensagem recebida sem nome de perfil gravam o
 * próprio telefone em `name` (a coluna precisa de algo para a lista
 * mostrar). Isso não é um nome: "Olá, 5511999990000" não serve num
 * disparo, e a planilha que traz o nome de verdade deve preenchê-lo.
 */

import { normalizePhone, phonesMatch } from '@/lib/whatsapp/phone-utils';

/** Só dígitos e pontuação de telefone. Qualquer letra já é nome. */
const PHONE_LIKE = /^[\d\s()+.-]+$/;

/**
 * True quando `name` está em branco ou é só o telefone do contato.
 *
 * "Mesmo telefone" é `phonesMatch` (tolera máscara, DDI e 9º dígito). Um
 * número que NÃO é o do contato segue valendo como nome: pode ser o código
 * do cliente, e não nos cabe apagá-lo.
 */
export function isBlankContactName(
  name: string | null | undefined,
  phone: string | null | undefined
): boolean {
  const text = name?.trim();
  if (!text) return true;
  if (!phone || !PHONE_LIKE.test(text) || !normalizePhone(text)) return false;
  return phonesMatch(text, phone);
}
