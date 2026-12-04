// ============================================================
// Serviço de contatos (SPEC 090 F2, §4.3; inventário §1.3).
//
// Uma porta só por enquanto: a `/api/v1` (o painel escreve contato no
// navegador e NÃO migra para cá — Q-6). Segue o padrão de
// `src/lib/service/types.ts`:
//
//   * `ctx.db` é service_role na v1: TODA consulta filtra
//     `account_id`, e filho sem a coluna (`contact_tags`,
//     `contact_custom_values`, `contact_notes`) só é tocado depois de o
//     contato ser carregado na conta. Contato de outra conta = 404.
//   * Sem `dry_run` (P-14): contato não tem definição a validar.
//   * Atividade (P-6): criar, editar e apagar o contato são gravados
//     pelo gatilho da 084 como `system` (o gatilho não conhece a chave).
//     O que o app grava à mão — etiquetas e opt-in/opt-out — sai com o
//     ator do `ctx` (`api` + nome da chave).
//   * Telefone (SPEC 050 D-5): a API pública só NORMALIZA (dígitos com
//     DDI, E.164 genérico); validação de DDD desligada de propósito.
//     É o que `findOrCreateContact` já faz — reaproveitado sem mudança.
//
// Os helpers de `src/lib/api/v1/contacts.ts` (serializador,
// find-or-create, troca de etiquetas, autor da linha) ficam onde estão:
// disparo, ingestão, formulário e agente de IA importam de lá.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { recordActivity } from '@/lib/activity/record';
import {
  CONTACT_SELECT,
  ContactError,
  findOrCreateContact,
  serializeContact,
  setContactTags,
  type ApiContact,
} from '@/lib/api/v1/contacts';
import { buildPage, keysetFilter, type Cursor } from '@/lib/api/v1/pagination';
import { isUuid } from '@/lib/api/uuid';
import { resolveImportTagIds } from '@/lib/contacts/resolve-import-tags';
import { setContactOptIn } from '@/lib/contacts/consent';
import type { OptInStatus } from '@/lib/contacts/consent-rules';
import { normalizeTagName } from '@/lib/tags';
import {
  badRequestError,
  internalError,
  notFound,
  isServiceError,
} from '@/lib/service/errors';
import { auditUserIdOf, toActivityActor } from '@/lib/service/context';
import {
  readAfterWrite,
  type WrittenRef,
} from '@/lib/service/read-after-write';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

// ------------------------------------------------------------
// Forma pública
// ------------------------------------------------------------

/** Embeds de tags e valores de campo, para serializar a ficha inteira. */
export const CONTACT_DETAIL_SELECT = `${CONTACT_SELECT}, contact_custom_values(value, custom_fields(id, field_name))`;

export interface ApiContactConsent {
  status: OptInStatus;
  /** Como o estado atual foi definido (`manual`, `api`, `inbound_keyword`…). */
  source: string | null;
  /** Quando o estado atual passou a valer; `null` = nunca declarado. */
  updated_at: string | null;
}

export interface ApiContactCustomField {
  id: string;
  name: string;
  value: string | null;
}

export interface ApiContactDetail extends ApiContact {
  consent: ApiContactConsent;
  custom_fields: ApiContactCustomField[];
}

type RawCustomJoin = {
  value: string | null;
  custom_fields: { id: string; field_name: string } | null;
};

const OPT_IN_STATUSES: readonly OptInStatus[] = [
  'opted_in',
  'opted_out',
  'unknown',
];

/** `serializeContact` + consentimento e campos personalizados (F2). */
export function serializeContactDetail(
  row: Record<string, unknown>
): ApiContactDetail {
  const status = row.opt_in_status as OptInStatus | undefined;
  const joins =
    (row.contact_custom_values as RawCustomJoin[] | undefined) ?? [];
  return {
    ...serializeContact(row),
    consent: {
      status: status && OPT_IN_STATUSES.includes(status) ? status : 'unknown',
      source: (row.opt_in_source as string | null | undefined) ?? null,
      updated_at: (row.opt_in_updated_at as string | null | undefined) ?? null,
    },
    custom_fields: joins
      .filter((j) => j.custom_fields != null)
      .map((j) => ({
        id: j.custom_fields!.id,
        name: j.custom_fields!.field_name,
        value: j.value ?? null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ------------------------------------------------------------
// Limites de entrada
// ------------------------------------------------------------

export const MAX_TAGS_PER_CALL = 50;
export const MAX_TAG_NAME = 100;
export const MAX_CUSTOM_FIELDS_PER_CALL = 50;
export const MAX_CUSTOM_VALUE = 2000;

// ------------------------------------------------------------
// Erros de contato (`ContactError` dos helpers antigos → ServiceError)
// ------------------------------------------------------------

function fromContactError(err: unknown, where: string): never {
  if (isServiceError(err)) throw err;
  if (err instanceof ContactError) {
    const code = err.code ?? (err.status === 400 ? 'bad_request' : 'internal');
    if (code === 'internal') throw internalError(where, err);
    throw new ServiceError(code, err.message, err.status);
  }
  throw internalError(where, err);
}

/** 400 `invalid_reference`: id ou nome que não existe na conta. */
export function invalidReference(
  message: string,
  details?: Record<string, unknown>
): ServiceError {
  return new ServiceError('invalid_reference', message, 400, details);
}

// ------------------------------------------------------------
// Leitura
// ------------------------------------------------------------

// Valores de filtro do PostgREST são delimitados por vírgula e
// parênteses: tirar o que quebraria a gramática do `.or()` antes de
// interpolar. Deixa o que um nome ou telefone tem de verdade.
export function sanitizeSearch(raw: string): string {
  return raw.replace(/[^\p{L}\p{N} +@.\-_]/gu, '').trim();
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * `updated_since` (RFC 3339): data (`2026-12-01`, meia-noite UTC) ou
 * data e hora COM fuso (`2026-12-01T10:00:00Z`, `…-03:00`). Hora sem
 * fuso é recusada: o servidor não adivinha o fuso do cliente. O `+` de
 * um fuso positivo chega como espaço quando o cliente não o codifica
 * na URL — devolvido antes de validar. Devolve ISO em UTC.
 */
export function parseUpdatedSince(raw: string | null): string | null {
  if (raw === null) return null;
  const value = raw.trim().replace(/ (\d{2}:?\d{2})$/, '+$1');
  if (!value) throw badRequestError("'updated_since' must not be empty");
  const shaped = DATE_ONLY_RE.test(value)
    ? `${value}T00:00:00Z`
    : DATE_TIME_RE.test(value)
      ? value
      : null;
  const ms = shaped ? Date.parse(shaped) : NaN;
  if (Number.isNaN(ms)) {
    throw badRequestError(
      "'updated_since' must be an RFC 3339 date (2026-12-01) or date-time with a time zone (2026-12-01T10:00:00Z)"
    );
  }
  return new Date(ms).toISOString();
}

export interface ListContactsInput {
  limit: number;
  cursor: Cursor | null;
  search?: string | null;
  /** Id de etiqueta. */
  tag?: string | null;
  /** ISO em UTC, já validado por `parseUpdatedSince`. */
  updatedSince?: string | null;
}

export async function listContacts(
  ctx: ServiceCtx,
  input: ListContactsInput
): Promise<{ items: ApiContactDetail[]; nextCursor: string | null }> {
  const search = sanitizeSearch(input.search ?? '');
  const tag = input.tag?.trim() || null;
  if (tag && !isUuid(tag)) {
    throw badRequestError("'tag' must be a tag id (UUID)");
  }

  // Com etiqueta, um INNER join com apelido serve só ao WHERE: o pai
  // fica se tiver a etiqueta, e o embed principal continua trazendo
  // TODAS as etiquetas do contato. Uma consulta, paginada por limit+1.
  const selectClause = tag
    ? `${CONTACT_DETAIL_SELECT}, tag_filter:contact_tags!inner(tag_id)`
    : CONTACT_DETAIL_SELECT;

  let query = ctx.db
    .from('contacts')
    .select(selectClause)
    .eq('account_id', ctx.accountId);

  if (search) {
    query = query.or(`name.ilike.*${search}*,phone.ilike.*${search}*`);
  }
  if (tag) query = query.eq('tag_filter.tag_id', tag);
  if (input.updatedSince) query = query.gte('updated_at', input.updatedSince);

  query = query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);

  const kf = keysetFilter(input.cursor);
  if (kf) query = query.or(kf);

  const { data, error } = await query;
  if (error) throw internalError('contacts list failed', error);

  // `selectClause` é string montada em tempo de execução: o supabase-js
  // não infere o tipo da linha.
  const { items, nextCursor } = buildPage(
    (data ?? []) as unknown as Array<{ created_at: string; id: string }>,
    input.limit
  );
  return {
    items: items.map((r) =>
      serializeContactDetail(r as Record<string, unknown>)
    ),
    nextCursor,
  };
}

/** Carrega a ficha na conta, ou 404 (inclusive id malformado). */
export async function getContact(
  ctx: ServiceCtx,
  id: string
): Promise<ApiContactDetail> {
  if (!isUuid(id)) throw notFound('Contact');
  const { data, error } = await ctx.db
    .from('contacts')
    .select(CONTACT_DETAIL_SELECT)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) throw internalError('contact read failed', error);
  if (!data) throw notFound('Contact');
  return serializeContactDetail(data as Record<string, unknown>);
}

/** Só a existência na conta (e o rótulo), antes de qualquer escrita. */
async function loadContactInAccount(
  ctx: ServiceCtx,
  id: string
): Promise<{ id: string; name: string | null; phone: string }> {
  if (!isUuid(id)) throw notFound('Contact');
  const { data, error } = await ctx.db
    .from('contacts')
    .select('id, name, phone')
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) throw internalError('contact lookup failed', error);
  if (!data) throw notFound('Contact');
  return data as { id: string; name: string | null; phone: string };
}

// ------------------------------------------------------------
// Entrada: parsers puros (400 antes de qualquer escrita)
// ------------------------------------------------------------

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Nomes de etiqueta: lista de strings, sem vazias, com teto. */
export function parseTagNames(raw: unknown, field = 'tags'): string[] {
  if (!Array.isArray(raw)) {
    throw badRequestError(`'${field}' must be an array of tag names`);
  }
  if (raw.length > MAX_TAGS_PER_CALL) {
    throw badRequestError(
      `'${field}' accepts at most ${MAX_TAGS_PER_CALL} tags per call`
    );
  }
  const names: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item.trim()) {
      throw badRequestError(`'${field}' must contain only non-empty strings`);
    }
    if (item.trim().length > MAX_TAG_NAME) {
      throw badRequestError(
        `Tag names in '${field}' must be at most ${MAX_TAG_NAME} characters`
      );
    }
    names.push(item.trim());
  }
  return names;
}

export type CustomFieldPatch = Record<string, string | null>;

/**
 * `custom_fields`: objeto `{ <id ou nome do campo>: valor }`. Valor
 * string, número ou booleano (gravado como texto); `null` ou `""`
 * apaga o valor. A chave é resolvida contra a conta em `updateContact`.
 */
export function parseCustomFields(raw: unknown): CustomFieldPatch {
  if (!isPlainObject(raw)) {
    throw badRequestError(
      "'custom_fields' must be an object of { field id or name: value }"
    );
  }
  const entries = Object.entries(raw);
  if (entries.length > MAX_CUSTOM_FIELDS_PER_CALL) {
    throw badRequestError(
      `'custom_fields' accepts at most ${MAX_CUSTOM_FIELDS_PER_CALL} fields per call`
    );
  }
  const out: CustomFieldPatch = {};
  for (const [key, value] of entries) {
    if (!key.trim()) {
      throw badRequestError("'custom_fields' keys must not be empty");
    }
    let text: string | null;
    if (value === null) text = null;
    else if (typeof value === 'string') text = value;
    else if (typeof value === 'number' && Number.isFinite(value))
      text = String(value);
    else if (typeof value === 'boolean') text = String(value);
    else {
      throw badRequestError(
        `'custom_fields.${key}' must be a string, number, boolean or null`
      );
    }
    if (text !== null && text.length > MAX_CUSTOM_VALUE) {
      throw badRequestError(
        `'custom_fields.${key}' must be at most ${MAX_CUSTOM_VALUE} characters`
      );
    }
    out[key] = text === '' ? null : text;
  }
  return out;
}

/** `consent`: `{ "status": "opted_in" | "opted_out" }`, como o painel. */
export function parseConsent(raw: unknown): 'opted_in' | 'opted_out' {
  const status = isPlainObject(raw) ? raw.status : undefined;
  if (status !== 'opted_in' && status !== 'opted_out') {
    throw badRequestError(
      '\'consent\' must be an object { "status": "opted_in" | "opted_out" }'
    );
  }
  return status;
}

export interface ContactPatch {
  name?: string | null;
  email?: string | null;
  company?: string | null;
  /** Substitui todas as etiquetas (comportamento anterior à F2). */
  tags?: string[];
  custom_fields?: CustomFieldPatch;
  consent?: 'opted_in' | 'opted_out';
}

/**
 * Corpo do `PATCH /contacts/{id}`. Um campo só muda quando a CHAVE
 * está presente; `null` limpa um escalar. Tipo errado é 400, nunca
 * ignorado. `tags` mantém o contrato antigo: itens que não são string
 * são descartados.
 */
export function parseContactPatch(body: unknown): ContactPatch {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  const patch: ContactPatch = {};
  for (const field of ['name', 'email', 'company'] as const) {
    if (!(field in body)) continue;
    const value = body[field];
    if (value === null || typeof value === 'string') patch[field] = value;
    else throw badRequestError(`'${field}' must be a string or null`);
  }
  if (Array.isArray(body.tags)) {
    patch.tags = body.tags.filter((t): t is string => typeof t === 'string');
  }
  if ('custom_fields' in body && body.custom_fields !== undefined) {
    patch.custom_fields = parseCustomFields(body.custom_fields);
  }
  if ('consent' in body && body.consent !== undefined) {
    patch.consent = parseConsent(body.consent);
  }
  return patch;
}

// ------------------------------------------------------------
// Etiquetas: atividade
// ------------------------------------------------------------

async function tagNamesByIds(
  ctx: ServiceCtx,
  ids: string[]
): Promise<string[]> {
  if (ids.length === 0) return [];
  const { data } = await ctx.db
    .from('tags')
    .select('id, name')
    .eq('account_id', ctx.accountId)
    .in('id', ids);
  const byId = new Map(
    ((data ?? []) as { id: string; name: string }[]).map((t) => [t.id, t.name])
  );
  return ids.map((id) => byId.get(id) ?? id);
}

/** `contact.tagged` / `contact.untagged`, só para mudança real (P-6). */
async function recordTagActivity(
  ctx: ServiceCtx,
  contactId: string,
  change: { added: string[]; removed: string[] },
  names?: { added?: string[]; removed?: string[] }
): Promise<void> {
  const events: Array<
    ['contact.tagged' | 'contact.untagged', string[], string[] | undefined]
  > = [
    ['contact.tagged', change.added, names?.added],
    ['contact.untagged', change.removed, names?.removed],
  ];
  for (const [action, ids, known] of events) {
    if (ids.length === 0) continue;
    const tagNames = known ?? (await tagNamesByIds(ctx, ids));
    await recordActivity(ctx.db, {
      accountId: ctx.accountId,
      action,
      resourceType: 'contact',
      resourceId: contactId,
      contactId,
      resourceLabel: tagNames.join(', '),
      actor: toActivityActor(ctx.actor),
      metadata: { tags: tagNames, tag_ids: ids },
    });
  }
}

/** O `updated_at` sobe com qualquer UPDATE (gatilho da 001); o gatilho
 *  de atividade da 084 ignora mudança só de `updated_at`. Serve ao
 *  `updated_since` quando a mudança foi em tabela filha. */
async function touchContact(ctx: ServiceCtx, id: string): Promise<void> {
  const { error } = await ctx.db
    .from('contacts')
    .update({ updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('account_id', ctx.accountId);
  if (error) throw internalError('contact touch failed', error);
}

// ------------------------------------------------------------
// Criar
// ------------------------------------------------------------

export interface CreateContactInput {
  phone: string;
  name?: string;
  email?: string;
  company?: string;
  /** Substitui as etiquetas do contato (criado ou achado). */
  tags?: string[];
}

/**
 * Find-or-create por telefone (o `POST /contacts` de sempre). O
 * contato novo é registrado como `system` pelo gatilho (P-6); as
 * etiquetas, com o ator do `ctx`.
 */
export async function createContact(
  ctx: ServiceCtx,
  input: CreateContactInput
): Promise<{ contact: ApiContactDetail | WrittenRef; created: boolean }> {
  const auditUserId = auditUserIdOf(ctx.actor);
  let id: string;
  let created: boolean;
  try {
    ({ id, created } = await findOrCreateContact(
      ctx.db,
      ctx.accountId,
      auditUserId,
      input
    ));
    if (input.tags) {
      const change = await setContactTags(
        ctx.db,
        ctx.accountId,
        auditUserId,
        id,
        input.tags
      );
      await recordTagActivity(ctx, id, change);
    }
  } catch (err) {
    fromContactError(err, 'contact create failed');
  }
  // Gravado: a releitura não pode virar 500 (Q-22).
  const contact = await readAfterWrite('contact', id, () =>
    getContact(ctx, id)
  );
  return { contact, created };
}

// ------------------------------------------------------------
// Editar
// ------------------------------------------------------------

/**
 * Resolve as chaves de `custom_fields` (id ou nome, sem caixa) contra
 * os campos da conta. Desconhecida ou ambígua (dois campos com o mesmo
 * nome, sem índice único — SPEC 055 §2.2) = 400 `invalid_reference`,
 * tudo de uma vez e antes de qualquer escrita.
 */
async function resolveCustomFieldKeys(
  ctx: ServiceCtx,
  patch: CustomFieldPatch
): Promise<Map<string, string | null>> {
  const { data, error } = await ctx.db
    .from('custom_fields')
    .select('id, field_name')
    .eq('account_id', ctx.accountId);
  if (error) throw internalError('custom fields lookup failed', error);
  const fields = (data ?? []) as { id: string; field_name: string }[];
  const byId = new Set(fields.map((f) => f.id));
  const byName = new Map<string, string[]>();
  for (const f of fields) {
    const key = String(f.field_name).trim().toLowerCase();
    byName.set(key, [...(byName.get(key) ?? []), f.id]);
  }

  const unknown: string[] = [];
  const ambiguous: string[] = [];
  // Por id do campo: a mesma coluna citada por id e por nome fica com
  // o último valor do corpo.
  const resolved = new Map<string, string | null>();
  for (const [key, value] of Object.entries(patch)) {
    const trimmed = key.trim();
    if (isUuid(trimmed) && byId.has(trimmed)) {
      resolved.set(trimmed, value);
      continue;
    }
    const ids = byName.get(trimmed.toLowerCase()) ?? [];
    if (ids.length === 1) resolved.set(ids[0], value);
    else if (ids.length > 1) ambiguous.push(key);
    else unknown.push(key);
  }
  if (unknown.length || ambiguous.length) {
    throw invalidReference(
      'custom_fields references fields that do not exist in this account or match more than one field',
      { unknown_fields: unknown, ambiguous_fields: ambiguous }
    );
  }
  return resolved;
}

async function writeCustomValues(
  ctx: ServiceCtx,
  contactId: string,
  values: Map<string, string | null>
): Promise<boolean> {
  const upserts: {
    contact_id: string;
    custom_field_id: string;
    value: string;
  }[] = [];
  const clears: string[] = [];
  for (const [fieldId, value] of values) {
    if (value === null) clears.push(fieldId);
    else
      upserts.push({ contact_id: contactId, custom_field_id: fieldId, value });
  }
  // Upsert por (contato, campo): nunca o apagar-e-reinserir do painel,
  // que levaria os campos que este pedido não cita.
  if (upserts.length > 0) {
    const { error } = await ctx.db
      .from('contact_custom_values')
      .upsert(upserts, { onConflict: 'contact_id,custom_field_id' });
    if (error) throw internalError('custom values upsert failed', error);
  }
  if (clears.length > 0) {
    const { error } = await ctx.db
      .from('contact_custom_values')
      .delete()
      .eq('contact_id', contactId)
      .in('custom_field_id', clears);
    if (error) throw internalError('custom values delete failed', error);
  }
  return upserts.length + clears.length > 0;
}

/**
 * `PATCH /contacts/{id}`. Valida tudo (conta, campos referidos) antes
 * de escrever; depois grava na ordem escalares → etiquetas → campos →
 * consentimento. O consentimento passa pela RPC `set_contact_opt_in`
 * (INVOKER, não confere conta sob service_role): por isso o contato é
 * carregado na conta ANTES (inventário §1.5).
 */
export async function updateContact(
  ctx: ServiceCtx,
  id: string,
  patch: ContactPatch
): Promise<ApiContactDetail> {
  await loadContactInAccount(ctx, id);
  const customValues = patch.custom_fields
    ? await resolveCustomFieldKeys(ctx, patch.custom_fields)
    : null;

  const updates: Record<string, unknown> = {};
  for (const field of ['name', 'email', 'company'] as const) {
    if (field in patch) updates[field] = patch[field];
  }
  let rowUpdated = false;
  if (Object.keys(updates).length > 0) {
    updates.updated_at = new Date().toISOString();
    const { error } = await ctx.db
      .from('contacts')
      .update(updates)
      .eq('id', id)
      .eq('account_id', ctx.accountId);
    if (error) throw internalError('contact update failed', error);
    rowUpdated = true;
  }

  let childChanged = false;
  if (patch.tags) {
    try {
      const change = await setContactTags(
        ctx.db,
        ctx.accountId,
        auditUserIdOf(ctx.actor),
        id,
        patch.tags
      );
      await recordTagActivity(ctx, id, change);
      childChanged ||= change.added.length + change.removed.length > 0;
    } catch (err) {
      fromContactError(err, 'contact tags replace failed');
    }
  }
  if (customValues && customValues.size > 0) {
    childChanged ||= await writeCustomValues(ctx, id, customValues);
  }
  if (childChanged && !rowUpdated) await touchContact(ctx, id);

  if (patch.consent) {
    try {
      await setContactOptIn(ctx.db, {
        contactId: id,
        status: patch.consent,
        source: 'api',
        accountId: ctx.accountId,
        actor: toActivityActor(ctx.actor),
      });
    } catch (err) {
      throw internalError('contact consent update failed', err);
    }
  }

  return getContact(ctx, id);
}

// ------------------------------------------------------------
// Etiquetas: acrescentar e tirar
// ------------------------------------------------------------

/**
 * Acrescenta etiquetas por nome sem tirar as outras (o `PATCH` só
 * substitui tudo). Nome sem etiqueta na conta é criado, como no `PATCH`
 * e no `POST /contacts` (`resolveImportTagIds`).
 */
export async function addContactTags(
  ctx: ServiceCtx,
  id: string,
  tagNames: string[]
): Promise<ApiContactDetail> {
  await loadContactInAccount(ctx, id);
  if (tagNames.length === 0) return getContact(ctx, id);

  let tagIdByKey: Map<string, string>;
  try {
    ({ tagIdByKey } = await resolveImportTagIds(ctx.db, {
      accountId: ctx.accountId,
      userId: auditUserIdOf(ctx.actor),
      tagNames,
      canCreateTags: true,
    }));
  } catch (err) {
    throw internalError('tag resolve failed', err);
  }

  const { data: current, error: readErr } = await ctx.db
    .from('contact_tags')
    .select('tag_id')
    .eq('contact_id', id);
  if (readErr) throw internalError('contact tags read failed', readErr);
  const existing = new Set((current ?? []).map((r) => r.tag_id as string));

  const added: string[] = [];
  for (const name of tagNames) {
    const tagId = tagIdByKey.get(normalizeTagName(name));
    if (!tagId || existing.has(tagId) || added.includes(tagId)) continue;
    added.push(tagId);
  }
  if (added.length > 0) {
    const { error } = await ctx.db.from('contact_tags').upsert(
      added.map((tag_id) => ({ contact_id: id, tag_id })),
      { onConflict: 'contact_id,tag_id', ignoreDuplicates: true }
    );
    if (error) throw internalError('contact tags insert failed', error);
    await touchContact(ctx, id);
    // Rótulo com o nome GRAVADO da etiqueta, não a caixa do pedido.
    await recordTagActivity(ctx, id, { added, removed: [] });
  }
  return getContact(ctx, id);
}

/**
 * Tira uma etiqueta: `tag` é o id ou o nome (sem caixa). Etiqueta que
 * não existe na conta = 404; existe mas o contato não a tem = 200 sem
 * mudança (`removed: false`).
 */
export async function removeContactTag(
  ctx: ServiceCtx,
  id: string,
  tag: string
): Promise<{ contact: ApiContactDetail; removed: boolean }> {
  await loadContactInAccount(ctx, id);
  const ref = tag.trim();
  if (!ref) throw notFound('Tag');

  const { data: tags, error: tagErr } = await ctx.db
    .from('tags')
    .select('id, name')
    .eq('account_id', ctx.accountId);
  if (tagErr) throw internalError('tags lookup failed', tagErr);
  const list = (tags ?? []) as { id: string; name: string }[];
  const byId = isUuid(ref) ? list.find((t) => t.id === ref) : undefined;
  const byName = list.filter(
    (t) => normalizeTagName(t.name) === normalizeTagName(ref)
  );
  // O índice único da 038 é por `lower(name)` na conta: no máximo um.
  const hit = byId ?? byName[0];
  if (!hit) throw notFound('Tag');

  const { data: deleted, error } = await ctx.db
    .from('contact_tags')
    .delete()
    .eq('contact_id', id)
    .eq('tag_id', hit.id)
    .select('tag_id');
  if (error) throw internalError('contact tag delete failed', error);
  const removed = (deleted ?? []).length > 0;
  if (removed) {
    await touchContact(ctx, id);
    await recordTagActivity(
      ctx,
      id,
      { added: [], removed: [hit.id] },
      { removed: [hit.name] }
    );
  }
  return { contact: await getContact(ctx, id), removed };
}

// ------------------------------------------------------------
// Apagar
// ------------------------------------------------------------

export interface DeleteContactResult {
  id: string;
  deleted: true;
  /** Apagado em cascata junto com o contato (contado logo antes). */
  removed: {
    conversations: number;
    messages: number;
    notes: number;
    tags: number;
    custom_values: number;
    form_responses: number;
  };
  /** Mantido, com o contato desligado (`ON DELETE SET NULL`). */
  unlinked: {
    deals: number;
    broadcast_recipients: number;
    flow_runs: number;
  };
}

/** Ids por `.in()` vão na URL: em lotes, para não estourar o limite. */
const IN_CHUNK = 100;

async function countRows(
  db: SupabaseClient,
  table: string,
  column: string,
  value: string | string[]
): Promise<number> {
  if (Array.isArray(value)) {
    let total = 0;
    for (let i = 0; i < value.length; i += IN_CHUNK) {
      const { count, error } = await db
        .from(table)
        .select('*', { count: 'exact', head: true })
        .in(column, value.slice(i, i + IN_CHUNK));
      if (error) throw internalError(`count ${table} failed`, error);
      total += count ?? 0;
    }
    return total;
  }
  const { count, error } = await db
    .from(table)
    .select('*', { count: 'exact', head: true })
    .eq(column, value);
  if (error) throw internalError(`count ${table} failed`, error);
  return count ?? 0;
}

/**
 * Mesmo efeito do painel: apaga a linha de `contacts` e o banco faz o
 * resto (inventário §1.3). A contagem é lida ANTES (o que o `DELETE`
 * vai levar); uma escrita concorrente no meio pode deixá-la um pouco
 * defasada. A atividade `contact.deleted` é do gatilho (P-6).
 */
export async function deleteContact(
  ctx: ServiceCtx,
  id: string
): Promise<DeleteContactResult> {
  await loadContactInAccount(ctx, id);

  // Filhos por `contact_id`: o contato já foi achado NESTA conta, e um
  // id de contato pertence a uma conta só.
  const { data: convs, error: convErr } = await ctx.db
    .from('conversations')
    .select('id')
    .eq('contact_id', id)
    .eq('account_id', ctx.accountId);
  if (convErr) throw internalError('count conversations failed', convErr);
  const convIds = (convs ?? []).map((c) => c.id as string);

  const [
    messages,
    notes,
    tags,
    customValues,
    formResponses,
    deals,
    recipients,
    flowRuns,
  ] = await Promise.all([
    countRows(ctx.db, 'messages', 'conversation_id', convIds),
    countRows(ctx.db, 'contact_notes', 'contact_id', id),
    countRows(ctx.db, 'contact_tags', 'contact_id', id),
    countRows(ctx.db, 'contact_custom_values', 'contact_id', id),
    countRows(ctx.db, 'form_responses', 'contact_id', id),
    countRows(ctx.db, 'deals', 'contact_id', id),
    countRows(ctx.db, 'broadcast_recipients', 'contact_id', id),
    countRows(ctx.db, 'flow_runs', 'contact_id', id),
  ]);

  const { data: gone, error } = await ctx.db
    .from('contacts')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select('id');
  if (error) throw internalError('contact delete failed', error);
  // Apagado por outro pedido entre a leitura e o DELETE.
  if (!gone || gone.length === 0) throw notFound('Contact');

  return {
    id,
    deleted: true,
    removed: {
      conversations: convIds.length,
      messages,
      notes,
      tags,
      custom_values: customValues,
      form_responses: formResponses,
    },
    unlinked: {
      deals,
      broadcast_recipients: recipients,
      flow_runs: flowRuns,
    },
  };
}
