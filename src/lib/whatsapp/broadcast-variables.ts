/**
 * Resolução das variáveis de template por destinatário.
 *
 * Veio de `useBroadcastSending` quando o envio migrou para o servidor
 * (SPEC 044 §6.1). Continua sendo lógica pura + uma leitura em lote:
 * nada aqui depende de rodar no navegador, e é justamente por isso que
 * dava para mover sem reescrever.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { isBlankContactName } from '@/lib/contacts/contact-name';
import type { Contact } from '@/types';

import { extractVariableIndices } from './template-validators';

/**
 * Mapeamento de variáveis — cada placeholder do template (pela chave,
 * normalmente "1", "2", …) é resolvido no momento do envio. `field`
 * aponta para um campo nativo do contato (name/phone/email/company);
 * `custom_field` aponta para uma linha de `contact_custom_values`
 * chaveada pelo `custom_fields.id` guardado em `value`.
 *
 * `fallback` vale para `field` e `custom_field`: é o texto usado quando o
 * contato não tem o campo preenchido. Em `static` é ignorado.
 */
export type VariableMapping = { fallback?: string } & (
  | { type: 'static'; value: string }
  | { type: 'field'; value: string }
  | { type: 'custom_field'; value: string }
);

/** contactId → (customFieldId → valor). */
export type CustomValueIndex = Map<string, Map<string, string>>;

/**
 * O valor de um campo nativo do contato, para o envio e para a prévia do
 * wizard. Nome que é só o telefone do contato vale como vazio.
 */
export function contactFieldValue(
  contact: Contact,
  field: string
): string | undefined {
  switch (field) {
    case 'name':
      return isBlankContactName(contact.name, contact.phone)
        ? undefined
        : contact.name;
    case 'phone':
      return contact.phone;
    case 'email':
      return contact.email;
    case 'company':
      return contact.company;
    default:
      return undefined;
  }
}

/**
 * Resolve os placeholders para UM contato. Estáticos e campos nativos
 * resolvem de forma síncrona; campos personalizados leem do índice
 * pré-montado, para o laço de envio não fazer N+1.
 */
export function resolveVariables(
  variables: Record<string, VariableMapping>,
  contact: Contact,
  customValues?: Map<string, string>
): string[] {
  // As chaves são tipicamente "1","2",… — a ordenação numérica mantém
  // {{1}} antes de {{10}}.
  const keys = Object.keys(variables).sort((a, b) => {
    const an = Number(a);
    const bn = Number(b);
    if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
    return a.localeCompare(b);
  });

  return keys.map((key) => {
    const v = variables[key];
    if (v.type === 'static') return v.value;

    const resolved =
      v.type === 'field'
        ? contactFieldValue(contact, v.value)
        : customValues?.get(v.value);

    if (resolved?.trim()) return resolved;
    // Vai como digitado (sem trim): um espaço à esquerda pode ser
    // proposital quando o template não tem um antes do `{{N}}`.
    return v.fallback?.trim() ? v.fallback : '';
  });
}

/**
 * A Meta recusa parâmetro de corpo vazio com um `131008` genérico. Devolve
 * o motivo legível quando algum está em branco, para o envio nem sair;
 * `null` quando todos estão preenchidos.
 *
 * Sem `template` (linha local ausente) confere todos os `params`; com ela,
 * só os que o corpo usa — os excedentes são descartados no envio.
 * Parâmetro FALTANDO não é tratado aqui: `buildSendComponents` já recusa.
 *
 * `params` chega sem tipo garantido (corpo JSON da rota antiga): o que não
 * é lista vira recusa daquele destinatário, nunca exceção — um `throw`
 * aqui abortaria o lote com parte das mensagens já enviada.
 */
export function emptyVariableError(
  params: unknown,
  template: { body_text?: string | null } | null | undefined
): string | null {
  if (!Array.isArray(params)) {
    return 'Not sent: template parameters for this recipient must be an array.';
  }
  const count = template?.body_text
    ? extractVariableIndices(template.body_text).length
    : params.length;
  const index = params
    .slice(0, count)
    .findIndex((p) => !String(p ?? '').trim());
  if (index === -1) return null;
  // Sem prefixo `(#N)`: não é erro da Meta (`meta-errors.ts` o reconhece
  // pelo texto).
  return `Not sent: template variable {{${index + 1}}} is empty for this recipient.`;
}

/**
 * Lê `contact_custom_values` em lote para um conjunto de contatos.
 *
 * Pagina o `.in(...)`: o PostgREST corta a cláusula IN por volta de
 * 1000 valores, então uma audiência de planilha com 5 000 linhas
 * casaria só o primeiro pedaço e o resto viria com variável vazia.
 */
export async function fetchCustomValueIndex(
  db: SupabaseClient,
  contactIds: string[]
): Promise<CustomValueIndex> {
  const index: CustomValueIndex = new Map();
  if (contactIds.length === 0) return index;

  const PAGE = 500;
  for (let i = 0; i < contactIds.length; i += PAGE) {
    const slice = contactIds.slice(i, i + PAGE);
    const { data } = await db
      .from('contact_custom_values')
      .select('contact_id, custom_field_id, value')
      .in('contact_id', slice);

    for (const row of data ?? []) {
      const bucket = index.get(row.contact_id) ?? new Map<string, string>();
      bucket.set(row.custom_field_id, row.value ?? '');
      index.set(row.contact_id, bucket);
    }
  }
  return index;
}

/**
 * True quando o mapeamento usa pelo menos um campo personalizado — o
 * único caso em que vale pagar a leitura em lote acima.
 */
export function usesCustomFields(
  variables: Record<string, VariableMapping>
): boolean {
  return Object.values(variables).some((v) => v.type === 'custom_field');
}
