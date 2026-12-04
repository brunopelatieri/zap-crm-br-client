// ============================================================
// Serviço de formulários (SPEC 090 F4, §4.5 e §5.1; inventário F0 §1.3).
//
// Uma regra, duas portas: as rotas internas `/api/forms/**` (sessão, RLS)
// e a API pública `/api/v1/forms/**` (chave de API, service_role) chamam
// estas funções com um `ServiceCtx`. Nada de `NextResponse`, papel ou item
// de plano aqui — a rota autentica, confere `forms_enabled` e traduz o
// `ServiceError` (`toApiV1Response` na v1, `toFormsInternalResponse` na
// interna, que mantém o JSON de hoje).
//
// Com a chave, o `db` é service_role: TODA consulta filtra
// `account_id = ctx.accountId`, e formulário de outra conta é 404. As duas
// RPCs que a 097 guarda com `is_account_member` (lê `auth.uid()`) não
// funcionam sem sessão; para o ator `api` o serviço chama as variantes da
// migração 113 (`*_for_account`), só executáveis por service_role. A rota
// interna continua nas da 097.
//
// Atividade: as ações que o painel já registrava continuam iguais para os
// dois atores. `form.updated` (metadados e blocos) só é gravada para o ator
// `api`: o construtor do painel salva em dois PUTs por clique e não
// registrava edição (extração sem mudança de comportamento no painel).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { isUuid } from '@/lib/api/uuid';
import type { ValidationIssue } from '@/lib/api/v1/dry-run';
import { validationMessage } from '@/lib/api/v1/dry-run';
import {
  commitWrite,
  toActivityActor,
  auditUserIdOf,
} from '@/lib/service/context';
import {
  badRequestError,
  internalError,
  invalidState,
  notFound,
  throwIfQuota,
} from '@/lib/service/errors';
import {
  ServiceError,
  type ServiceCtx,
  type WriteOutcome,
} from '@/lib/service/types';

import {
  insertFormWithSlug,
  loadFields,
  loadForm,
  type NewFormRow,
} from './account-api';
import {
  FORM_NAME_MAX,
  parseCreateBody,
  parseDuplicateBody,
  parseFieldsBody,
  parseFormPatch,
  parseLinkBody,
  type FormPatch,
} from './account-input';
import { recordFormActivity, type FormActivityAction } from './activity';
import {
  formPublicUrl,
  FORM_LINK_MAX_TTL_DAYS,
  signFormLink,
  verifyFormLink,
} from './link-token';
import { fileBelongsToResponse, listResponseFiles } from './response-display';
import { RESPONSES_DELETE_MAX_IDS } from './responses-query';
import { isReservedSlug, isValidSlug, SLUG_PATTERN } from './slug';
import { buildFormTemplate } from './templates';
import { FORM_UPLOADS_BUCKET } from './uploads';
import { validateFormForPublish, type FormIssue } from './validate';
import type {
  AnswersSnapshot,
  Form,
  FormField,
  FormFieldInput,
  FormStatus,
  ResponseSource,
} from './types';

// ------------------------------------------------------------
// Erros
// ------------------------------------------------------------

/** Mensagem do `INVALID_FORM` que vem do banco (CHECK, parâmetro). */
export const INVALID_FORM_DEFINITION = 'Invalid form definition';

/**
 * `validation_failed` (422 na v1) com os problemas de `validate.ts`.
 * Guarda a lista original (`formIssues`) e o status da rota interna
 * (`internalStatus`): o painel lê `{ error: 'INVALID_FORM', issues }` com
 * 422 (publicação) ou 400 (erro do banco), e isso não muda.
 */
export class FormsValidationError extends ServiceError {
  readonly formIssues: FormIssue[];
  readonly internalStatus: number;

  constructor(
    formIssues: FormIssue[],
    opts: { internalStatus?: number; message?: string } = {}
  ) {
    super(
      'validation_failed',
      opts.message ?? validationMessage(formIssues.length),
      422,
      { issues: formIssues.map(toValidationIssue) }
    );
    this.name = 'FormsValidationError';
    this.formIssues = formIssues;
    this.internalStatus = opts.internalStatus ?? 422;
  }
}

/** Problema de `validate.ts` → formato `{ path, message, code }` da v1. */
export function toValidationIssue(issue: FormIssue): ValidationIssue {
  return {
    path: issue.field ?? '',
    message: issue.detail ? `${issue.code}: ${issue.detail}` : issue.code,
    code: issue.code,
  };
}

interface PgLikeError {
  code?: string;
  message?: string;
}

/**
 * Erro do Postgres/PostgREST → `ServiceError` (sempre lança). Mesma tabela
 * de `mapFormsDbError`, com os códigos da v1: quota (403 na v1, 409 na
 * interna), slug (`slug_taken`), chave duplicada e CHECK (`INVALID_FORM`),
 * 42501 da RPC (não existe ou de outra conta → 404).
 */
export function throwFormsDbError(err: unknown, where: string): never {
  throwIfQuota(err);
  const e = (err && typeof err === 'object' ? err : {}) as PgLikeError;
  const message = e.message ?? '';
  if (e.code === '23505') {
    if (message.includes('forms_slug_key')) {
      throw new ServiceError('slug_taken', 'Slug already in use', 409);
    }
    if (
      message.includes('form_fields_form_key_unique') ||
      message.includes('idx_form_fields_one_identity')
    ) {
      throw new FormsValidationError([{ code: 'key_duplicate' }], {
        internalStatus: 400,
      });
    }
  }
  if (e.code === '23514' || e.code === '22023' || e.code === '22P02') {
    throw new FormsValidationError([], {
      internalStatus: 400,
      message: INVALID_FORM_DEFINITION,
    });
  }
  if (e.code === '42501') throw notFound('Form');
  throw internalError(`forms ${where}`, err);
}

function parsed<T>(
  result: { ok: true; value: T } | { ok: false; error: string }
): T {
  if (!result.ok) throw badRequestError(result.error);
  return result.value;
}

// ------------------------------------------------------------
// Leitura
// ------------------------------------------------------------

/** Formulário da conta, ou 404 (id inválido, inexistente, outra conta). */
export async function requireForm(ctx: ServiceCtx, id: string): Promise<Form> {
  if (!isUuid(id)) throw notFound('Form');
  let form: Form | null;
  try {
    form = await loadForm(ctx.db, ctx.accountId, id);
  } catch (err) {
    throw internalError('forms load', err);
  }
  if (!form) throw notFound('Form');
  return form;
}

/** Blocos de um formulário JÁ carregado na conta (filho sem RLS na v1). */
async function fieldsOf(ctx: ServiceCtx, form: Form): Promise<FormField[]> {
  try {
    return await loadFields(ctx.db, form.id);
  } catch (err) {
    throw internalError('forms load fields', err);
  }
}

export async function getForm(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<{ form: Form; fields: FormField[] }> {
  const form = await requireForm(ctx, input.id);
  return { form, fields: await fieldsOf(ctx, form) };
}

async function ownSlugs(ctx: ServiceCtx): Promise<string[]> {
  const { data } = await ctx.db
    .from('forms')
    .select('slug')
    .eq('account_id', ctx.accountId);
  return ((data ?? []) as { slug: string }[]).map((r) => r.slug);
}

// ------------------------------------------------------------
// Blocos (RPC por porta)
// ------------------------------------------------------------

/**
 * Substitui os blocos na transação da RPC. Ator `user` → `form_fields_replace`
 * (097, sessão); ator `api` → `form_fields_replace_for_account` (113,
 * service_role, guarda por conta). O formulário já foi carregado na conta.
 */
async function replaceFieldsRpc(
  ctx: ServiceCtx,
  formId: string,
  fields: readonly FormFieldInput[]
): Promise<FormField[]> {
  const { data, error } =
    ctx.actor.kind === 'api'
      ? await ctx.db.rpc('form_fields_replace_for_account', {
          p_account_id: ctx.accountId,
          p_form_id: formId,
          p_fields: fields,
        })
      : await ctx.db.rpc('form_fields_replace', {
          p_form_id: formId,
          p_fields: fields,
        });
  if (error) throw error;
  return (data ?? []) as FormField[];
}

/** Desfaz um INSERT de formulário cujo bloco falhou (melhor esforço). */
async function undoInsert(ctx: ServiceCtx, formId: string): Promise<void> {
  await ctx.db
    .from('forms')
    .delete()
    .eq('id', formId)
    .eq('account_id', ctx.accountId);
}

async function record(
  ctx: ServiceCtx,
  action: FormActivityAction,
  form: Pick<Form, 'id' | 'name'>,
  metadata?: Record<string, unknown>
): Promise<void> {
  await recordFormActivity(ctx.db, {
    accountId: ctx.accountId,
    action,
    form: { id: form.id, name: form.name },
    actor: toActivityActor(ctx.actor),
    ...(metadata ? { metadata } : {}),
  });
}

// ------------------------------------------------------------
// Criar e duplicar (nascem rascunho)
// ------------------------------------------------------------

export interface FormWithFields {
  form: Form;
  fields: FormField[];
}

export interface NewFormPreview {
  form: NewFormRow & { status: 'draft' };
  fields: FormFieldInput[];
}

async function insertWithFields(
  ctx: ServiceCtx,
  row: NewFormRow,
  fields: readonly FormFieldInput[],
  where: string
): Promise<FormWithFields> {
  const slugs = await ownSlugs(ctx);
  let form: Form;
  try {
    form = await insertFormWithSlug(
      ctx.db,
      { accountId: ctx.accountId, userId: auditUserIdOf(ctx.actor) },
      row,
      slugs
    );
  } catch (err) {
    throwFormsDbError(err, where);
  }
  try {
    return { form, fields: await replaceFieldsRpc(ctx, form.id, fields) };
  } catch (err) {
    // Formulário sem blocos não serve: desfaz o INSERT.
    await undoInsert(ctx, form.id);
    throwFormsDbError(err, `${where} fields`);
  }
}

/** `POST` — cria de um modelo (`template`, `locale`, `name`). */
export async function createForm(
  ctx: ServiceCtx,
  input: { body: unknown }
): Promise<WriteOutcome<FormWithFields, NewFormPreview>> {
  const {
    template: templateId,
    locale,
    name,
  } = parsed(parseCreateBody(input.body));
  const template = buildFormTemplate(templateId, locale);
  const row: NewFormRow = {
    name: name ?? template.name,
    locale,
    description: template.description,
    theme: template.theme,
    settings: template.settings,
    scoring: template.bands.length ? { bands: template.bands } : {},
    portal_visibility: 'none',
    ai_offerable: false,
    ai_offer_hint: null,
  };
  return commitWrite(
    ctx,
    { form: { ...row, status: 'draft' as const }, fields: template.fields },
    async () => {
      const out = await insertWithFields(ctx, row, template.fields, 'create');
      await record(ctx, 'form.created', out.form, { template: templateId });
      return out;
    }
  );
}

/** `POST …/duplicate` — cópia em rascunho, slug novo, sem respostas. */
export async function duplicateForm(
  ctx: ServiceCtx,
  input: { id: string; body: unknown }
): Promise<WriteOutcome<FormWithFields, NewFormPreview>> {
  const body = parsed(parseDuplicateBody(input.body));
  const source = await requireForm(ctx, input.id);
  const sourceFields = await fieldsOf(ctx, source);

  const row: NewFormRow = {
    name: (body.name ?? `${source.name} (copy)`).slice(0, FORM_NAME_MAX),
    locale: source.locale,
    description: source.description,
    theme: source.theme,
    settings: source.settings,
    scoring: source.scoring,
    portal_visibility: source.portal_visibility,
    ai_offerable: source.ai_offerable,
    ai_offer_hint: source.ai_offer_hint,
  };
  // Sem `id`: a RPC cria linhas novas (o id antigo pertence ao original).
  const copies: FormFieldInput[] = sourceFields.map((f) => ({
    key: f.key,
    position: f.position,
    type: f.type,
    label: f.label,
    description: f.description,
    required: f.required,
    is_identity: f.is_identity,
    options: f.options,
    validation: f.validation,
    media: f.media,
    mapping: f.mapping,
    show_if: f.show_if,
  }));

  return commitWrite(
    ctx,
    { form: { ...row, status: 'draft' as const }, fields: copies },
    async () => {
      const out = await insertWithFields(ctx, row, copies, 'duplicate');
      await record(ctx, 'form.created', out.form, {
        duplicated_from: source.id,
      });
      return out;
    }
  );
}

// ------------------------------------------------------------
// Editar
// ------------------------------------------------------------

/**
 * `PUT` — salva o rascunho (nome, slug, tema, configurações, faixas…) sem
 * validar publicação, exceto num formulário PUBLICADO: lá vale a validação
 * do publish (o link ao vivo nunca fica quebrado). Arquivado: 409.
 */
export async function updateForm(
  ctx: ServiceCtx,
  input: { id: string; body: unknown }
): Promise<WriteOutcome<Form, FormPatch>> {
  if (!isUuid(input.id)) throw notFound('Form');
  const patch = parsed(
    parseFormPatch(input.body, { accountId: ctx.accountId })
  );
  if (Object.keys(patch).length === 0) {
    throw badRequestError('Nothing to update');
  }

  const form = await requireForm(ctx, input.id);
  if (form.status === 'archived') {
    throw invalidState('Archived forms cannot be edited', {
      status: form.status,
    });
  }

  if (
    patch.slug !== undefined &&
    patch.slug !== form.slug &&
    !isValidSlug(patch.slug)
  ) {
    const code =
      SLUG_PATTERN.test(patch.slug) && isReservedSlug(patch.slug)
        ? 'slug_reserved'
        : 'slug_invalid';
    throw new FormsValidationError([{ code }]);
  }

  if (form.status === 'published') {
    const merged = { ...form, ...patch } as Form;
    const issues = validateFormForPublish(merged, await fieldsOf(ctx, form));
    if (issues.length > 0) throw new FormsValidationError(issues);
  }

  return commitWrite(ctx, patch, async () => {
    const { data, error } = await ctx.db
      .from('forms')
      .update(patch)
      .eq('id', form.id)
      .eq('account_id', ctx.accountId)
      .select('*')
      .maybeSingle();
    if (error) throwFormsDbError(error, 'update');
    if (!data) throw notFound('Form');
    const updated = data as Form;
    if (ctx.actor.kind === 'api') {
      await record(ctx, 'form.updated', updated, {
        part: 'settings',
        changed: Object.keys(patch).sort(),
      });
    }
    return updated;
  });
}

/**
 * `PUT …/fields` — substitui a lista de blocos (mantém os ids que vierem).
 * Rascunho aceita bloco incompleto; publicado passa por
 * `validateFormForPublish`; arquivado: 409.
 */
export async function replaceFormFields(
  ctx: ServiceCtx,
  input: { id: string; body: unknown }
): Promise<
  WriteOutcome<
    { fields: FormField[]; version: number | null },
    { fields: FormFieldInput[] }
  >
> {
  if (!isUuid(input.id)) throw notFound('Form');
  const fields = parsed(
    parseFieldsBody(input.body, { accountId: ctx.accountId })
  );

  const form = await requireForm(ctx, input.id);
  if (form.status === 'archived') {
    throw invalidState('Archived forms cannot be edited', {
      status: form.status,
    });
  }
  if (form.status === 'published') {
    const issues = validateFormForPublish(form, fields);
    if (issues.length > 0) throw new FormsValidationError(issues);
  }

  return commitWrite(ctx, { fields }, async () => {
    let saved: FormField[];
    try {
      saved = await replaceFieldsRpc(ctx, form.id, fields);
    } catch (err) {
      throwFormsDbError(err, 'replace fields');
    }
    let fresh: Form | null = null;
    try {
      fresh = await loadForm(ctx.db, ctx.accountId, form.id);
    } catch (err) {
      throw internalError('forms reload', err);
    }
    if (ctx.actor.kind === 'api') {
      await record(ctx, 'form.updated', form, {
        part: 'fields',
        count: saved.length,
      });
    }
    return { fields: saved, version: fresh?.version ?? null };
  });
}

// ------------------------------------------------------------
// Transições de estado (SPEC 085 §4.5)
// ------------------------------------------------------------

export type FormTransition = 'publish' | 'unpublish' | 'archive' | 'restore';

interface TransitionSpec {
  from: readonly FormStatus[];
  patch: () => Record<string, unknown>;
  action: FormActivityAction;
  /** Roda `validateFormForPublish` (só o publish). */
  validate?: boolean;
}

const TRANSITIONS: Record<FormTransition, TransitionSpec> = {
  publish: {
    from: ['draft'],
    patch: () => ({
      status: 'published',
      published_at: new Date().toISOString(),
      archived_at: null,
    }),
    action: 'form.published',
    validate: true,
  },
  unpublish: {
    from: ['published'],
    patch: () => ({ status: 'draft' }),
    action: 'form.unpublished',
  },
  archive: {
    from: ['draft', 'published'],
    patch: () => ({
      status: 'archived',
      archived_at: new Date().toISOString(),
    }),
    action: 'form.archived',
  },
  restore: {
    from: ['archived'],
    patch: () => ({ status: 'draft', archived_at: null }),
    action: 'form.restored',
  },
};

function transitionStateError(form: Pick<Form, 'status'>): ServiceError {
  return invalidState(`Form is ${form.status}`, { status: form.status });
}

/**
 * `draft → published`, `published → draft`, `draft|published → archived`,
 * `archived → draft`. O UPDATE leva `status IN (from)` e `account_id` na
 * própria instrução: duas transições concorrentes não passam as duas.
 * Restaurar passa pelo gatilho de quota (`quota_exceeded`).
 */
export async function transitionForm(
  ctx: ServiceCtx,
  input: { id: string; transition: FormTransition }
): Promise<WriteOutcome<Form, Record<string, unknown>>> {
  const spec = TRANSITIONS[input.transition];
  const form = await requireForm(ctx, input.id);
  if (!spec.from.includes(form.status)) throw transitionStateError(form);

  if (spec.validate) {
    const issues = validateFormForPublish(form, await fieldsOf(ctx, form));
    if (issues.length > 0) throw new FormsValidationError(issues);
  }

  const patch = spec.patch();
  return commitWrite(ctx, patch, async () => {
    const { data, error } = await ctx.db
      .from('forms')
      .update(patch)
      .eq('id', form.id)
      .eq('account_id', ctx.accountId)
      .in('status', [...spec.from])
      .select('*')
      .maybeSingle();
    if (error) throwFormsDbError(error, spec.action);
    if (!data) {
      // Outra transição venceu entre a leitura e o UPDATE.
      const now = await loadForm(ctx.db, ctx.accountId, form.id).catch(
        () => null
      );
      throw transitionStateError(now ?? form);
    }
    await record(ctx, spec.action, form);
    return data as Form;
  });
}

// ------------------------------------------------------------
// Excluir (P-20: a regra do painel)
// ------------------------------------------------------------

/**
 * Só fora do ar e sem respostas: a FK `form_responses.form_id` é CASCADE,
 * então apagar com uma resposta chegando apagaria o lead junto. Com
 * respostas: `form_has_responses` com a contagem (apagar tudo =
 * `responses/delete` e depois `DELETE`).
 */
export async function deleteForm(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<{ deleted: true; form: Pick<Form, 'id' | 'name'> }> {
  const form = await requireForm(ctx, input.id);
  if (form.status === 'published') {
    throw invalidState('Unpublish the form before deleting it', {
      status: form.status,
    });
  }

  const { count, error: countErr } = await ctx.db
    .from('form_responses')
    .select('id', { count: 'exact', head: true })
    .eq('form_id', form.id)
    .eq('account_id', ctx.accountId);
  if (countErr) throwFormsDbError(countErr, 'count responses');
  if ((count ?? 0) > 0) {
    throw new ServiceError(
      'form_has_responses',
      'Delete the form responses before deleting the form',
      409,
      { count }
    );
  }

  // `status <> published` in the DELETE itself: a publish that lands
  // between the check above and here does not lose the live form.
  const { data: gone, error } = await ctx.db
    .from('forms')
    .delete()
    .eq('id', form.id)
    .eq('account_id', ctx.accountId)
    .neq('status', 'published')
    .select('id');
  if (error) throwFormsDbError(error, 'delete');
  if (!gone || gone.length === 0) {
    const now = await loadForm(ctx.db, ctx.accountId, form.id).catch(
      () => null
    );
    if (!now) throw notFound('Form');
    throw invalidState('Unpublish the form before deleting it', {
      status: now.status,
    });
  }

  await record(ctx, 'form.deleted', form);
  return { deleted: true, form: { id: form.id, name: form.name } };
}

// ------------------------------------------------------------
// Apagar respostas
// ------------------------------------------------------------

const REMOVE_CHUNK = 100;

interface DeleteRow {
  storage_path: string | null;
  deleted_count: number | string | null;
  freed_bytes: number | string | null;
}

export interface DeleteResponsesInput {
  id: string;
  body: unknown;
  /** Painel: exige `confirm_name` igual ao nome (a UI pede). A v1 não: o
   *  escopo `forms:delete` é a autorização, e o MCP confere o nome antes. */
  requireConfirmName: boolean;
  /** Cliente service_role para o bucket `form-uploads` e o contador de
   *  bytes (`form_upload_bytes_add` é só de service_role). A rota interna
   *  passa `supabaseAdmin()` depois de confirmar `admin`; a v1, o cliente
   *  da chave. Fica fora do serviço: `lib/forms` só importa o
   *  `admin-client` onde o teste de isolamento permite. */
  storageAdmin: Pick<SupabaseClient, 'storage' | 'rpc'>;
}

function parseDeleteBody(raw: unknown): {
  ids: string[] | null;
  all: boolean;
  confirmName: unknown;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw badRequestError('Invalid JSON body');
  }
  const body = raw as { ids?: unknown; all?: unknown; confirm_name?: unknown };
  const all = body.all === true;
  if (!all) {
    if (
      !Array.isArray(body.ids) ||
      body.ids.length === 0 ||
      body.ids.length > RESPONSES_DELETE_MAX_IDS ||
      !body.ids.every(isUuid)
    ) {
      throw badRequestError('ids must be 1 to 500 UUIDs, or all must be true');
    }
    return { ids: body.ids as string[], all, confirmName: body.confirm_name };
  }
  if (body.ids !== undefined) {
    throw badRequestError('Send either ids or all, not both');
  }
  return { ids: null, all, confirmName: body.confirm_name };
}

/**
 * `{ ids }` ou `{ all: true }`. A RPC apaga e devolve os caminhos dos
 * arquivos; o servidor remove os objetos do bucket (melhor esforço: o que
 * sobrar a varredura recolhe) e devolve os bytes à quota. O contador
 * mensal de respostas não volta.
 */
export async function deleteFormResponses(
  ctx: ServiceCtx,
  input: DeleteResponsesInput
): Promise<{ deleted: number; filesRemoved: number }> {
  if (!isUuid(input.id)) throw notFound('Form');
  const body = parseDeleteBody(input.body);
  const form = await requireForm(ctx, input.id);
  if (
    input.requireConfirmName &&
    (typeof body.confirmName !== 'string' ||
      body.confirmName.trim() !== form.name.trim())
  ) {
    throw badRequestError('Confirmation does not match the form name');
  }

  const { data, error } =
    ctx.actor.kind === 'api'
      ? await ctx.db.rpc('form_responses_delete_for_account', {
          p_account_id: ctx.accountId,
          p_form_id: form.id,
          p_ids: body.ids,
        })
      : await ctx.db.rpc('form_responses_delete', {
          p_form_id: form.id,
          p_ids: body.ids,
        });
  if (error) throwFormsDbError(error, 'responses delete');

  const rows = (data ?? []) as DeleteRow[];
  const deleted = Number(rows[0]?.deleted_count ?? 0);
  const freedBytes = Number(rows[0]?.freed_bytes ?? 0);
  // Só caminhos desta conta e deste formulário: a RPC devolve o que estava
  // no instantâneo, e o instantâneo veio de um visitante.
  const prefix = `account-${ctx.accountId}/${form.id}/`;
  const paths = rows
    .map((r) => r.storage_path)
    .filter(
      (p): p is string =>
        typeof p === 'string' &&
        p.startsWith(prefix) &&
        !p.split('/').includes('..')
    );

  let filesRemoved = 0;
  if (paths.length > 0) {
    const admin = input.storageAdmin;
    for (let i = 0; i < paths.length; i += REMOVE_CHUNK) {
      const chunk = paths.slice(i, i + REMOVE_CHUNK);
      try {
        const { error: rmError } = await admin.storage
          .from(FORM_UPLOADS_BUCKET)
          .remove(chunk);
        if (rmError) {
          console.error('[forms] responses delete: remove failed');
        } else {
          filesRemoved += chunk.length;
        }
      } catch {
        console.error('[forms] responses delete: remove threw');
      }
    }
  }

  if (freedBytes > 0) {
    try {
      await input.storageAdmin.rpc('form_upload_bytes_add', {
        p_account_id: ctx.accountId,
        p_delta: -freedBytes,
      });
    } catch {
      console.error('[forms] responses delete: quota refund failed');
    }
  }

  await record(ctx, 'form.responses_deleted', form, {
    count: deleted,
    all: body.all,
  });
  return { deleted, filesRemoved };
}

// ------------------------------------------------------------
// Link com token (PRD 084 D-2/D-3)
// ------------------------------------------------------------

export interface CreateLinkInput {
  id: string;
  body: unknown;
  /** Origem pública do deploy (`resolveRequestOrigin`); a rota resolve. */
  origin: string;
  /** Fonte padrão quando o corpo não manda (`inbox` no painel, `api` na v1). */
  defaultSource?: ResponseSource;
  /** v1: sem `contact_id`, devolve o link genérico (`/f/<slug>`, que pede
   *  o telefone). O painel exige o contato (o genérico vem do GET). */
  allowGeneric?: boolean;
}

function parseTtlDays(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < 1 ||
    raw > FORM_LINK_MAX_TTL_DAYS
  ) {
    throw badRequestError(
      `ttl_days must be an integer from 1 to ${FORM_LINK_MAX_TTL_DAYS}`
    );
  }
  return raw;
}

/**
 * Link com token para um contato da conta. Só formulário publicado; sem
 * `FORM_LINK_SECRET`: 503 `form_link_secret_missing` (o link genérico
 * segue valendo). `ttl_days` opcional (1 a 365), senão o do formulário.
 */
export async function createFormLink(
  ctx: ServiceCtx,
  input: CreateLinkInput
): Promise<{ url: string; expires_at: string | null }> {
  if (!isUuid(input.id)) throw notFound('Form');
  const raw =
    input.body && typeof input.body === 'object' && !Array.isArray(input.body)
      ? (input.body as Record<string, unknown>)
      : null;
  const generic =
    input.allowGeneric === true &&
    raw !== null &&
    (raw.contact_id === undefined || raw.contact_id === null);

  let contactId: string | null = null;
  let source: ResponseSource = input.defaultSource ?? 'inbox';
  let ttlDays: number | undefined;
  if (!generic) {
    const link = parsed(
      parseLinkBody(
        raw && input.defaultSource
          ? { source: input.defaultSource, ...raw }
          : input.body
      )
    );
    contactId = link.contactId;
    source = link.source;
    ttlDays = parseTtlDays(raw?.ttl_days);
  } else if (raw?.ttl_days !== undefined) {
    throw badRequestError('ttl_days needs contact_id');
  }

  const form = await requireForm(ctx, input.id);
  if (form.status !== 'published') {
    throw invalidState('Only published forms have links', {
      status: form.status,
    });
  }
  if (contactId === null) {
    // Generic link of a form that only accepts personal links would open
    // the neutral "unavailable" page: refuse instead of handing it out.
    if (form.settings?.accept_generic_link === false) {
      throw invalidState('This form only accepts personal links', {
        status: form.status,
        accept_generic_link: false,
      });
    }
    return { url: formPublicUrl(form.slug, input.origin), expires_at: null };
  }

  const { data: contact, error: contactErr } = await ctx.db
    .from('contacts')
    .select('id')
    .eq('id', contactId)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (contactErr) throw internalError('forms link contact lookup', contactErr);
  if (!contact) throw notFound('Contact');

  const token = signFormLink({
    formId: form.id,
    contactId,
    source,
    ttlDays: ttlDays ?? form.settings?.token_ttl_days,
  });
  if (!token) {
    throw new ServiceError(
      'form_link_secret_missing',
      'FORM_LINK_SECRET is not configured on this deployment',
      503
    );
  }

  const claims = verifyFormLink(token, form.id);
  return {
    url: formPublicUrl(form.slug, input.origin, token),
    expires_at: claims?.expiresAt.toISOString() ?? null,
  };
}

// ------------------------------------------------------------
// Leituras paginadas da API pública (cursor por chave, como toda a v1)
// ------------------------------------------------------------

export const FORM_LIST_COLUMNS =
  'id, name, slug, status, locale, version, published_at, archived_at, created_at, updated_at';

export interface FormStats {
  started_count: number;
  completed_count: number;
  completed_month: number;
  last_response_at: string | null;
}

export type FormListItem = Pick<
  Form,
  | 'id'
  | 'name'
  | 'slug'
  | 'status'
  | 'locale'
  | 'version'
  | 'published_at'
  | 'archived_at'
  | 'created_at'
  | 'updated_at'
> &
  FormStats;

export interface PageInput {
  limit: number;
  cursor: { createdAt: string; id: string } | null;
}

const FORM_STATUSES: readonly FormStatus[] = ['draft', 'published', 'archived'];

/** `?status=` de formulário: um valor conhecido, ou 400. */
export function parseFormStatus(raw: string | null): FormStatus | null {
  if (raw === null || raw === '') return null;
  if (!(FORM_STATUSES as readonly string[]).includes(raw)) {
    throw badRequestError("status must be 'draft', 'published' or 'archived'");
  }
  return raw as FormStatus;
}

/** Keyset `(coluna desc, id desc)` depois do cursor (valores já validados
 *  por `decodeCursor`: timestamp ISO e UUID). */
function keyset(column: string, cursor: PageInput['cursor']): string | null {
  if (!cursor) return null;
  return `${column}.lt.${cursor.createdAt},and(${column}.eq.${cursor.createdAt},id.lt.${cursor.id})`;
}

interface StatsRow {
  form_id: string;
  started_count: number | string;
  completed_count: number | string;
  completed_month: number | string;
  last_response_at: string | null;
}

/** Lista da conta, mais recentes primeiro, com os contadores de respostas. */
export async function listForms(
  ctx: ServiceCtx,
  input: PageInput & { status: FormStatus | null }
): Promise<{ items: FormListItem[]; hasMore: boolean }> {
  let query = ctx.db
    .from('forms')
    .select(FORM_LIST_COLUMNS)
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);
  if (input.status) query = query.eq('status', input.status);
  const filter = keyset('created_at', input.cursor);
  if (filter) query = query.or(filter);
  const { data, error } = await query;
  if (error) throw internalError('forms list', error);

  const rows = (data ?? []) as unknown as Omit<FormListItem, keyof FormStats>[];
  const hasMore = rows.length > input.limit;
  const page = rows.slice(0, input.limit);

  // `forms_list_stats` filtra pela conta recebida (INVOKER, funciona com
  // service_role). Sem ela a lista ainda serve, com zeros.
  const stats = new Map<string, StatsRow>();
  if (page.length > 0) {
    const res = await ctx.db.rpc('forms_list_stats', {
      p_account_id: ctx.accountId,
    });
    if (res.error) {
      console.error('[forms] forms_list_stats failed:', res.error.code);
    }
    for (const r of (res.data ?? []) as StatsRow[]) stats.set(r.form_id, r);
  }

  return {
    items: page.map((f) => {
      const s = stats.get(f.id);
      return {
        ...f,
        started_count: Number(s?.started_count ?? 0),
        completed_count: Number(s?.completed_count ?? 0),
        completed_month: Number(s?.completed_month ?? 0),
        last_response_at: s?.last_response_at ?? null,
      };
    }),
    hasMore,
  };
}

/** Colunas que a conta pode ler de uma resposta (nunca hash, IP nem token). */
export const API_RESPONSE_COLUMNS =
  'id, form_id, contact_id, status, source, form_version, answers, score, band_key, upload_bytes, deal_id, utm, locale, started_at, completed_at, updated_at, contacts(id, name, phone)';

export interface ResponsesFilterInput {
  statuses: string[];
  band: string | null;
  /** Instante ISO: respostas iniciadas a partir dele. */
  since: string | null;
  contactId: string | null;
}

/** `?status=a,b&band=&since=&contact_id=` → filtro, ou 400. */
export function parseApiResponsesFilter(
  params: URLSearchParams
): ResponsesFilterInput {
  const statuses: string[] = [];
  const raw = params.get('status');
  if (raw) {
    for (const s of raw.split(',')) {
      if (!['partial', 'completed', 'abandoned'].includes(s)) {
        throw badRequestError(
          "status must be a comma list of 'partial', 'completed', 'abandoned'"
        );
      }
      if (!statuses.includes(s)) statuses.push(s);
    }
  }
  const band = params.get('band');
  if (band && !/^[A-Za-z0-9_-]{1,40}$/.test(band)) {
    throw badRequestError('band must be a band key');
  }
  const since = params.get('since');
  if (since && Number.isNaN(Date.parse(since))) {
    throw badRequestError('since must be an ISO 8601 timestamp');
  }
  const contactId = params.get('contact_id');
  if (contactId && !isUuid(contactId)) {
    throw badRequestError('contact_id must be a UUID');
  }
  return {
    statuses,
    band: band || null,
    since: since ? new Date(since).toISOString() : null,
    contactId: contactId || null,
  };
}

export interface ApiResponseRow {
  id: string;
  started_at: string;
  answers: Record<string, unknown>;
  [k: string]: unknown;
}

/** Respostas de um formulário da conta, mais recentes primeiro. */
export async function listFormResponses(
  ctx: ServiceCtx,
  input: PageInput & { id: string; filter: ResponsesFilterInput }
): Promise<{ items: ApiResponseRow[]; hasMore: boolean }> {
  const form = await requireForm(ctx, input.id);
  let query = ctx.db
    .from('form_responses')
    .select(API_RESPONSE_COLUMNS)
    .eq('form_id', form.id)
    .eq('account_id', ctx.accountId)
    .order('started_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);
  const f = input.filter;
  if (f.statuses.length === 1) query = query.eq('status', f.statuses[0]);
  else if (f.statuses.length > 1) query = query.in('status', f.statuses);
  if (f.band) query = query.eq('band_key', f.band);
  if (f.since) query = query.gte('started_at', f.since);
  if (f.contactId) query = query.eq('contact_id', f.contactId);
  const filter = keyset('started_at', input.cursor);
  if (filter) query = query.or(filter);

  const { data, error } = await query;
  if (error) throw internalError('forms responses list', error);
  const rows = (data ?? []) as unknown as ApiResponseRow[];
  return {
    items: rows.slice(0, input.limit),
    hasMore: rows.length > input.limit,
  };
}

/** Validade das URLs assinadas de arquivo (a mesma do painel). */
export const RESPONSE_FILE_URL_TTL_SECONDS = 10 * 60;

export interface ApiResponseFile {
  index: number;
  key: string;
  name: string;
  mime: string;
  size: number;
  url: string | null;
  expires_at: string | null;
}

/**
 * Uma resposta, com URLs assinadas de 10 min (`download`) para os
 * arquivos — só os da pasta desta resposta. Assina com `ctx.db`: na v1 é
 * service_role, e a conta já foi conferida pela leitura da linha.
 */
export async function getFormResponse(
  ctx: ServiceCtx,
  input: { id: string; responseId: string }
): Promise<{ response: ApiResponseRow; files: ApiResponseFile[] }> {
  if (!isUuid(input.responseId)) throw notFound('Response');
  const form = await requireForm(ctx, input.id);
  const { data, error } = await ctx.db
    .from('form_responses')
    .select(API_RESPONSE_COLUMNS)
    .eq('id', input.responseId)
    .eq('form_id', form.id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) throw internalError('forms response read', error);
  if (!data) throw notFound('Response');
  const response = data as unknown as ApiResponseRow;

  const files: ApiResponseFile[] = [];
  const expiresAt = new Date(
    Date.now() + RESPONSE_FILE_URL_TTL_SECONDS * 1000
  ).toISOString();
  for (const item of listResponseFiles(
    response.answers as unknown as AnswersSnapshot
  )) {
    let url: string | null = null;
    if (
      fileBelongsToResponse(item.file.path, ctx.accountId, form.id, response.id)
    ) {
      const { data: signed } = await ctx.db.storage
        .from(FORM_UPLOADS_BUCKET)
        .createSignedUrl(item.file.path, RESPONSE_FILE_URL_TTL_SECONDS, {
          download: item.file.name || true,
        });
      url = signed?.signedUrl ?? null;
    }
    files.push({
      index: item.index,
      key: item.key,
      name: item.file.name,
      mime: item.file.mime,
      size: item.file.size,
      url,
      expires_at: url ? expiresAt : null,
    });
  }
  return { response, files };
}
