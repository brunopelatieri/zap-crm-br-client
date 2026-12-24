/**
 * Reimportação: preencher o que está VAZIO num contato existente, sem
 * nunca sobrescrever o que já está preenchido (SPEC 057 D-2, COALESCE).
 *
 * Usado pelo envio do disparo (nome, e-mail, empresa), pela projeção da
 * triagem e pela importação em Contatos (só nome).
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { isBlankContactName } from './contact-name';

export type FillableField = 'name' | 'email' | 'company';

export type ContactFieldValues = Partial<Record<FillableField, string | null>>;

/** `phone` é o que revela um nome que é só o telefone. */
export type FillableContact = ContactFieldValues & { phone: string };

export interface ContactFill {
  id: string;
  patch: Partial<Record<FillableField, string>>;
  /** Como cada campo de `patch` estava na leitura. A gravação exige isso. */
  previous: ContactFieldValues;
}

export interface ContactFillResult {
  written: number;
  /** Mudaram (ou foram apagados) entre a leitura e a gravação. */
  conflicted: number;
  failed: number;
}

const FIELDS: FillableField[] = ['name', 'email', 'company'];

/** Linhas por chamada da RPC (= por evento no registro de atividade). */
const RPC_CHUNK = 1000;

/** `update`s simultâneos no caminho sem a RPC. */
const UPDATE_CONCURRENCY = 10;

/**
 * Os campos que estão vazios no contato e chegam preenchidos na linha.
 * Objeto vazio = nada a fazer. Só espaços conta como vazio dos dois lados;
 * no nome, o próprio telefone também (`isBlankContactName`).
 */
export function missingFields(
  contact: FillableContact,
  row: ContactFieldValues,
  fields: FillableField[] = FIELDS
): Partial<Record<FillableField, string>> {
  const isBlank = (field: FillableField, value: string | null | undefined) =>
    field === 'name'
      ? isBlankContactName(value, contact.phone)
      : !value?.trim();

  const patch: Partial<Record<FillableField, string>> = {};
  for (const field of fields) {
    const value = row[field];
    if (value && !isBlank(field, value) && isBlank(field, contact[field])) {
      patch[field] = value.trim();
    }
  }
  return patch;
}

/**
 * O preenchimento de um contato, ou `null` quando não há o que preencher.
 * Fotografa os valores lidos: chame ANTES de mutar o contato em memória.
 */
export function buildContactFill(
  contact: FillableContact & { id: string },
  row: ContactFieldValues,
  fields: FillableField[] = FIELDS
): ContactFill | null {
  const patch = missingFields(contact, row, fields);
  const changed = FIELDS.filter((field) => patch[field]);
  if (changed.length === 0) return null;

  const previous: ContactFieldValues = {};
  for (const field of changed) previous[field] = contact[field] ?? null;
  return { id: contact.id, patch, previous };
}

/**
 * Grava os preenchimentos, cada campo só se ele AINDA estiver como na
 * leitura. Entre ler e gravar passam a confirmação de cota e os inserts:
 * nesse meio-tempo um atendente pode ter posto o nome, trocado o telefone
 * ou excluído o contato. Por isso `update` e nunca `upsert` (que recriaria
 * o excluído), e nada além dos campos preenchidos vai na gravação.
 *
 * Caminho normal: a RPC `fill_contact_fields` (migração 127), um comando
 * por lote, que o registro de atividade resume em um evento. Banco sem a
 * 127 cai num `update` por contato, com a mesma regra.
 *
 * Falha não derruba a importação: é contada e devolvida.
 */
export async function writeContactFills(
  db: SupabaseClient,
  accountId: string,
  fills: ContactFill[]
): Promise<ContactFillResult> {
  const result: ContactFillResult = { written: 0, conflicted: 0, failed: 0 };

  for (let i = 0; i < fills.length; i += RPC_CHUNK) {
    const chunk = fills.slice(i, i + RPC_CHUNK);
    const { data, error } = await db.rpc('fill_contact_fields', {
      p_account_id: accountId,
      p_rows: chunk,
    });

    if (isMissingFunction(error)) {
      await updateOneByOne(db, accountId, fills.slice(i), result);
      return result;
    }
    if (error) {
      console.error('[writeContactFills] rpc error:', error);
      result.failed += chunk.length;
      continue;
    }
    const written = typeof data === 'number' ? data : 0;
    result.written += written;
    result.conflicted += chunk.length - written;
  }

  return result;
}

/** PostgREST sem a função no cache de schema, ou Postgres sem a função. */
function isMissingFunction(error: { code?: string } | null): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883';
}

async function updateOneByOne(
  db: SupabaseClient,
  accountId: string,
  fills: ContactFill[],
  result: ContactFillResult
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < fills.length) {
      const outcome = await updateOne(db, accountId, fills[next++]);
      result[outcome]++;
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(UPDATE_CONCURRENCY, fills.length) }, worker)
  );
}

async function updateOne(
  db: SupabaseClient,
  accountId: string,
  fill: ContactFill
): Promise<keyof ContactFillResult> {
  const fields = FIELDS.filter((field) => fill.patch[field]);
  const outcome = await updateFields(db, accountId, fill, fields);
  if (outcome !== 'conflicted' || fields.length === 1) return outcome;

  // Um campo mudou no intervalo: os outros ainda podem estar vazios.
  const outcomes: (keyof ContactFillResult)[] = [];
  for (const field of fields) {
    outcomes.push(await updateFields(db, accountId, fill, [field]));
  }
  if (outcomes.includes('failed')) return 'failed';
  return outcomes.includes('written') ? 'written' : 'conflicted';
}

async function updateFields(
  db: SupabaseClient,
  accountId: string,
  fill: ContactFill,
  fields: FillableField[]
): Promise<keyof ContactFillResult> {
  const patch = Object.fromEntries(fields.map((f) => [f, fill.patch[f]]));
  let query = db
    .from('contacts')
    .update(patch)
    .eq('id', fill.id)
    .eq('account_id', accountId);
  for (const field of fields) {
    const previous = fill.previous[field] ?? null;
    query =
      previous === null ? query.is(field, null) : query.eq(field, previous);
  }

  const { data, error } = await query.select('id');
  if (error) {
    console.error('[writeContactFills] update error:', error);
    return 'failed';
  }
  return data && data.length > 0 ? 'written' : 'conflicted';
}
