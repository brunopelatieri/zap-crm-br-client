/**
 * Descadastro (SPEC 044 §6.8) para quem dispara por NÚMERO, sem lista de
 * contatos: diz se um telefone pertence a um contato em `opted_out`.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { fetchAllRows } from '@/lib/contacts/export-fetch';
import { normalizePhone } from '@/lib/whatsapp/phone-utils';

/**
 * Chave de comparação: os 8 últimos dígitos, a mesma tolerância de
 * `phonesMatch` (tronco, nono dígito). Pode barrar um número de outro DDD
 * com o mesmo final; para descadastro, errar para o lado de não enviar.
 */
function matchKey(phone: string): string {
  return normalizePhone(phone).slice(-8);
}

/**
 * Carrega os descadastrados da conta e devolve o predicado. Lança se a
 * leitura falhar: sem saber quem saiu, quem chama não pode enviar.
 */
export async function loadOptedOutMatcher(
  db: SupabaseClient,
  accountId: string
): Promise<(phone: string) => boolean> {
  const rows = await fetchAllRows<{ phone: string | null }>((from, to) =>
    db
      .from('contacts')
      .select('phone')
      .eq('account_id', accountId)
      .eq('opt_in_status', 'opted_out')
      .order('id')
      .range(from, to)
  );
  const keys = new Set(rows.map((r) => matchKey(r.phone ?? '')));
  keys.delete('');
  return (phone) => keys.has(matchKey(phone));
}
