/**
 * Reimportação: preencher o que está VAZIO num contato existente, sem
 * nunca sobrescrever o que já está preenchido (SPEC 057 D-2, COALESCE).
 *
 * Usado pelo envio do disparo (nome, e-mail, empresa), pela projeção da
 * triagem e pela importação em Contatos (só nome).
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export type FillableField = 'name' | 'email' | 'company';

export type ContactFieldValues = Partial<Record<FillableField, string | null>>;

/** O mínimo para o upsert: as colunas NOT NULL sem default + os campos. */
export interface FillableContact extends ContactFieldValues {
  id: string;
  account_id: string;
  user_id: string;
  phone: string;
}

export interface ContactFill<T extends FillableContact = FillableContact> {
  contact: T;
  patch: Partial<Record<FillableField, string>>;
}

const FIELDS: FillableField[] = ['name', 'email', 'company'];

/** Linhas por upsert. */
const UPSERT_CHUNK = 200;

/**
 * Os campos que estão vazios no contato e chegam preenchidos na linha.
 * Objeto vazio = nada a fazer. Só espaços conta como vazio dos dois lados.
 */
export function missingFields(
  contact: ContactFieldValues,
  row: ContactFieldValues,
  fields: FillableField[] = FIELDS
): Partial<Record<FillableField, string>> {
  const patch: Partial<Record<FillableField, string>> = {};
  for (const field of fields) {
    const value = row[field]?.trim();
    if (value && !contact[field]?.trim()) patch[field] = value;
  }
  return patch;
}

/**
 * Grava os preenchimentos.
 *
 * Agrupados por FORMATO (quais campos) em vez de um upsert só: um lote
 * misturando "só e-mail" e "só empresa" formaria uma lista única de
 * colunas, e a linha sem `company` gravaria NULL nela via `ON CONFLICT DO
 * UPDATE SET company = EXCLUDED.company` — a sobrescrita silenciosa que a
 * D-2 proíbe (R-2). Cada linha leva `account_id`/`user_id`/`phone` porque
 * o Postgres valida a tupla do INSERT antes de olhar o ON CONFLICT.
 *
 * Falha de um lote não derruba a importação: é contada e devolvida.
 */
export async function writeContactFills(
  db: SupabaseClient,
  fills: ContactFill[]
): Promise<{ written: number; failed: number }> {
  const groups = new Map<string, Record<string, unknown>[]>();

  for (const { contact, patch } of fills) {
    const shape = FIELDS.filter((field) => patch[field]).join(',');
    if (!shape) continue;

    const rows = groups.get(shape) ?? [];
    rows.push({
      id: contact.id,
      account_id: contact.account_id,
      user_id: contact.user_id,
      phone: contact.phone,
      ...patch,
    });
    groups.set(shape, rows);
  }

  let written = 0;
  let failed = 0;

  for (const rows of groups.values()) {
    for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
      const chunk = rows.slice(i, i + UPSERT_CHUNK);
      const { error } = await db
        .from('contacts')
        .upsert(chunk, { onConflict: 'id' });
      if (error) {
        console.error('[writeContactFills] upsert error:', error);
        failed += chunk.length;
      } else {
        written += chunk.length;
      }
    }
  }

  return { written, failed };
}
