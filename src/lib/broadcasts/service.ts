// ============================================================
// Disparos — camada de serviço da API pública (SPEC 090 F7, §4.4).
//
// O que esta camada faz, e o que ela NÃO faz
//
//   Lançar e agendar não são reescritos aqui: `sendBroadcastDraft` e
//   `scheduleBroadcastDraft` ENVOLVEM `planDashboardBroadcast` e
//   `scheduleDashboardBroadcast` (broadcast-dispatch.ts) com
//   `adoptBroadcastId`, o mesmo caminho do painel: janela de horário,
//   opt-out pela categoria do template, cota de 24 h da Meta, cadência,
//   `broadcast_audit_log` (inventário §2.3). O resto (ler, criar e editar
//   rascunho, apagar rascunho, desagendar) é regra nova, sem rota interna
//   equivalente — o painel faz isso no navegador (inventário §1.3).
//
// Estados (SPEC §4.4, inventário §2.1)
//
//   Toda transição é `UPDATE … WHERE id AND account_id AND status = <de>`;
//   zero linhas = 409 `invalid_state` com o status atual. É isso que decide
//   a corrida com o cron (inventário §2.2): o claim do cron e o `cancel`
//   fazem `UPDATE … WHERE status = 'scheduled'`, e só um vence.
//
//   - `source = 'webhook'` (funil da SPEC 055): fora de tudo.
//   - Variante B (`parent_broadcast_id`): 409 em tudo; a A leva a B no
//     `cancel` e no `DELETE` (FK em cascata, 051).
//   - Teste A/B (variante A) e "checar antes de enviar" (SPEC 069): o
//     rascunho é do painel; a API só desagenda e apaga.
//
// Cliente: `ctx.db` é service_role na API (sem RLS). Toda consulta filtra
// `account_id`; recurso de outra conta = 404.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { recordActivity } from '@/lib/activity/record';
import type { ActivityAction } from '@/lib/activity/types';
import { isUuid } from '@/lib/api/uuid';
import type { Cursor } from '@/lib/api/v1/pagination';
import { keysetFilter } from '@/lib/api/v1/pagination';
import { estimateAudience, type AudienceConfig } from '@/lib/audience/estimate';
import { resolveAudienceContacts } from '@/lib/audience/resolve';
import { stageAudience } from '@/lib/audience/stage';
import { ChannelNotConfiguredError } from '@/lib/channels/errors';
import { excludesOptedOut, isOptedOut } from '@/lib/contacts/consent-rules';
import { isWhatsappInvalid } from '@/lib/contacts/whatsapp-status';
import {
  auditUserIdOf,
  commitWrite,
  toActivityActor,
} from '@/lib/service/context';
import {
  badRequestError,
  internalError,
  invalidState,
  notFound,
} from '@/lib/service/errors';
import {
  isWrittenRef,
  readAfterWrite,
  type WrittenRef,
} from '@/lib/service/read-after-write';
import {
  ServiceError,
  type ServiceCtx,
  type WriteOutcome,
} from '@/lib/service/types';
import {
  assertAccountCanBroadcast,
  assertBroadcastTemplateChannel,
  BroadcastError,
  toBroadcastChannelError,
} from '@/lib/whatsapp/broadcast-core';
import {
  planDashboardBroadcast,
  scheduleDashboardBroadcast,
  type DashboardBroadcastInput,
  type DashboardBroadcastPlan,
} from '@/lib/whatsapp/broadcast-dispatch';
import type { VariableMapping } from '@/lib/whatsapp/broadcast-variables';
import { resolveMediaRef } from '@/lib/storage/media-url';
import { storagePathInAccount } from '@/lib/storage/media-ownership';
import { resolveCloudConfig } from '@/lib/whatsapp/cloud-channels';
import { loadAccountQuota } from '@/lib/whatsapp/messaging-limit-server';
import { findTemplateRowForWaba } from '@/lib/whatsapp/template-waba';
import type { BroadcastStatus } from '@/types';

import { logBroadcastAudit, type BroadcastAuditEntry } from './audit';
import { persistableAudience } from './draft';
import { MAX_SCHEDULE_AHEAD_MS, MIN_SCHEDULE_AHEAD_MS } from './limits';
import { parseAudienceConfig, parseVariableMap } from './parse-audience';
import {
  describeSendWindow,
  isWithinSendWindow,
  nextWindowOpening,
} from './send-window';

const RESOURCE = 'Broadcast';

/** Colunas lidas por toda operação: o serializador da v1 sai daqui. */
export const BROADCAST_COLUMNS =
  'id, name, status, source, template_name, template_language, template_variables, audience_filter, channel_id, header_media_url, check_before_send, scheduled_at, scheduled_timezone, window_override, variant_label, parent_broadcast_id, ab_split_percent, total_recipients, sent_count, delivered_count, read_count, replied_count, failed_count, created_at, updated_at';

export interface BroadcastRow {
  id: string;
  name: string;
  status: BroadcastStatus;
  source: string | null;
  template_name: string;
  template_language: string | null;
  template_variables: unknown;
  audience_filter: unknown;
  channel_id: string | null;
  header_media_url: string | null;
  check_before_send: boolean | null;
  scheduled_at: string | null;
  scheduled_timezone: string | null;
  window_override: boolean | null;
  variant_label: 'A' | 'B' | null;
  parent_broadcast_id: string | null;
  ab_split_percent: number | null;
  total_recipients: number | null;
  sent_count: number | null;
  delivered_count: number | null;
  read_count: number | null;
  replied_count: number | null;
  failed_count: number | null;
  created_at: string;
  updated_at: string | null;
}

export const LISTABLE_STATUSES: readonly BroadcastStatus[] = [
  'draft',
  'scheduled',
  'sending',
  'sent',
  'failed',
  'streaming',
  'awaiting_check',
];

export type VariableMap = Record<string, VariableMapping>;

/** Audiência que a API aceita: só filtro (P-9). */
export type FilterAudience = AudienceConfig & {
  type: 'all' | 'tags' | 'custom_field';
};

export interface DraftCreateInput {
  name?: string;
  templateName: string;
  templateLanguage: string;
  channelId?: string | null;
  variables: VariableMap;
  headerMediaUrl?: string | null;
  /** Exatamente um dos dois. */
  audience?: FilterAudience;
  /** Telefones já normalizados (dígitos com DDI), sem repetição. */
  recipients?: string[];
}

export interface DraftPatch {
  name?: string;
  templateName?: string;
  templateLanguage?: string;
  channelId?: string | null;
  variables?: VariableMap;
  headerMediaUrl?: string | null;
  audience?: FilterAudience;
}

// ------------------------------------------------------------
// Erros
// ------------------------------------------------------------

/**
 * `BroadcastError` (broadcast-dispatch/core/stage) → `ServiceError` com o
 * vocabulário da v1. Dois códigos mudam de nome ao sair (P-25, P-5): a
 * cota de 24 h da Meta (`quota_exceeded` 409 no painel) vira
 * `messaging_limit_exceeded`, porque na v1 `quota_exceeded` é a quota de
 * PLANO (403); e a quota de contatos estourada ao materializar a
 * audiência vira essa quota de plano.
 */
export function fromBroadcastError(err: BroadcastError): ServiceError {
  if (err.code === 'quota_exceeded') {
    return new ServiceError('messaging_limit_exceeded', err.message, 409);
  }
  if (err.code === 'contact_quota_exceeded') {
    return new ServiceError('quota_exceeded', err.message, 403, {
      metric: 'contacts',
    });
  }
  if (err.code === 'draft_not_found') {
    // A adoção é `UPDATE … WHERE status = 'draft'`: zero linhas aqui é
    // alguém (o painel, outra chamada) ter mudado o estado no meio.
    return invalidState('The broadcast is no longer a draft.');
  }
  if (err.code === 'draft_changed') {
    // Q-14: um `PATCH` caiu entre a leitura do rascunho e a adoção. Nada
    // saiu; o cliente relê (a versão nova) e repete.
    return invalidState(
      'The broadcast was changed after it was read; read it again and retry.',
      { status: 'draft', reason: 'modified' }
    );
  }
  if (err.code === 'invalid_reference') {
    // Q-20: a única origem em broadcast-dispatch/core é a mídia do header
    // (`assertHeaderMediaInAccount`); mesma forma do rascunho (F8).
    return new ServiceError(err.code, err.message, 400, {
      references: [{ path: 'header_media_url', kind: 'media' }],
    });
  }
  if (err.status >= 500) {
    return internalError(`broadcast ${err.code}`, err);
  }
  return new ServiceError(err.code, err.message, err.status);
}

async function mapBroadcastErrors<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof BroadcastError) throw fromBroadcastError(err);
    if (err instanceof ChannelNotConfiguredError) {
      throw fromBroadcastError(toBroadcastChannelError(err));
    }
    throw err;
  }
}

function invalidReference(
  references: { path: string; kind: string; id: string }[]
): ServiceError {
  return new ServiceError(
    'invalid_reference',
    'Some ids do not belong to this account',
    400,
    { references }
  );
}

// ------------------------------------------------------------
// Leitura
// ------------------------------------------------------------

async function loadRow(
  ctx: ServiceCtx,
  id: string
): Promise<BroadcastRow | null> {
  // Id do caminho: fora do formato é 404 antes de chegar ao Postgres.
  if (!isUuid(id)) return null;
  return readRow(ctx, id);
}

/** Lê pela id (já conhecida do banco) dentro da conta. */
async function readRow(
  ctx: ServiceCtx,
  id: string
): Promise<BroadcastRow | null> {
  const { data, error } = await ctx.db
    .from('broadcasts')
    .select(BROADCAST_COLUMNS)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) throw internalError('broadcast read failed', error);
  return (data as BroadcastRow | null) ?? null;
}

/** Releitura depois de gravar: a linha tem de estar lá. */
async function readBack(ctx: ServiceCtx, id: string): Promise<BroadcastRow> {
  const row = await readRow(ctx, id);
  if (!row) throw internalError('broadcast read-back failed', null);
  return row;
}

export async function getBroadcast(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<BroadcastRow> {
  const row = await loadRow(ctx, input.id);
  if (!row) throw notFound(RESOURCE);
  return row;
}

export async function listBroadcastsPage(
  ctx: ServiceCtx,
  input: { limit: number; cursor: Cursor | null; status?: BroadcastStatus }
): Promise<{ items: BroadcastRow[]; hasMore: boolean }> {
  let query = ctx.db
    .from('broadcasts')
    .select(BROADCAST_COLUMNS)
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);
  if (input.status) query = query.eq('status', input.status);
  const filter = keysetFilter(input.cursor);
  if (filter) query = query.or(filter);
  const { data, error } = await query;
  if (error) throw internalError('broadcasts page failed', error);
  const rows = (data ?? []) as BroadcastRow[];
  return {
    items: rows.slice(0, input.limit),
    hasMore: rows.length > input.limit,
  };
}

// ------------------------------------------------------------
// Guardas de estado
// ------------------------------------------------------------

function notOperable(row: BroadcastRow, reason: string, message: string) {
  return invalidState(message, { status: row.status, reason });
}

/** Regras que valem em toda escrita (inventário §2.1). */
function assertOperable(row: BroadcastRow): void {
  if (row.source === 'webhook') {
    throw notOperable(
      row,
      'webhook_funnel',
      'A webhook funnel is managed by its webhook, not as a campaign.'
    );
  }
  if (row.parent_broadcast_id) {
    throw notOperable(
      row,
      'ab_variant',
      'This is the B variant of an A/B test: operate on the A variant instead.'
    );
  }
}

/** Rascunho do painel que a API não monta: só desagendar e apagar. */
function assertPlainCampaign(row: BroadcastRow): void {
  if (row.variant_label) {
    throw notOperable(
      row,
      'ab_test',
      'A/B tests are managed in the dashboard; the API can only unschedule or delete them.'
    );
  }
  if (row.check_before_send) {
    throw notOperable(
      row,
      'check_before_send',
      'This campaign checks numbers before sending; it is managed in the dashboard.'
    );
  }
}

function assertStatus(row: BroadcastRow, allowed: BroadcastStatus[]): void {
  if (!allowed.includes(row.status)) {
    throw invalidState(
      `The broadcast is '${row.status}'; this needs ${allowed.map((s) => `'${s}'`).join(' or ')}.`,
      { status: row.status }
    );
  }
}

/** Zero linhas num UPDATE condicional: relê para dizer o estado atual. */
async function lostRace(ctx: ServiceCtx, id: string): Promise<ServiceError> {
  const row = await readRow(ctx, id);
  if (!row) return notFound(RESOURCE);
  return invalidState(`The broadcast is now '${row.status}'.`, {
    status: row.status,
  });
}

async function hasStagedRows(ctx: ServiceCtx, id: string): Promise<boolean> {
  const { data, error } = await ctx.db
    .from('broadcast_audience_staging')
    .select('id')
    .eq('broadcast_id', id)
    .eq('account_id', ctx.accountId)
    .limit(1);
  if (error) throw internalError('broadcast staging read failed', error);
  return Array.isArray(data) && data.length > 0;
}

/**
 * A audiência de verdade de um rascunho, ou `null` quando não há nenhuma.
 *
 * Não usa `hydrateAudienceConfig` sozinha: para a TELA, "sem filtro e sem
 * triagem" vira `{ type: 'all' }` (o valor neutro do formulário, D-12) —
 * lançado, isso seria mandar para a base inteira. Aqui, só vale `all`
 * gravado de verdade; `csv` cru nunca (D-4); `staged` só apontando para
 * a própria linha.
 */
export function draftAudienceOf(
  row: Pick<BroadcastRow, 'id' | 'audience_filter'>,
  hasStaging: boolean
): AudienceConfig | null {
  const parsed = parseAudienceConfig(row.audience_filter);
  if (parsed && parsed.type !== 'csv' && parsed.type !== 'staged') {
    return parsed;
  }
  if (parsed?.type === 'staged' && parsed.draftId !== row.id) return null;
  return hasStaging ? { type: 'staged', draftId: row.id } : null;
}

function isStagedAudience(row: BroadcastRow, hasStaging: boolean): boolean {
  const raw = row.audience_filter as { type?: unknown } | null;
  return (
    hasStaging ||
    (!!raw &&
      typeof raw === 'object' &&
      (raw.type === 'staged' || raw.type === 'csv'))
  );
}

// ------------------------------------------------------------
// Referências da conta (canal, etiquetas, campo personalizado)
// ------------------------------------------------------------

async function idsInAccount(
  ctx: ServiceCtx,
  table: 'tags' | 'channels' | 'custom_fields',
  ids: string[]
): Promise<Set<string>> {
  const valid = [...new Set(ids.filter(isUuid).map((i) => i.toLowerCase()))];
  if (valid.length === 0) return new Set();
  const { data, error } = await ctx.db
    .from(table)
    .select('id')
    .eq('account_id', ctx.accountId)
    .in('id', valid);
  if (error) throw internalError(`broadcast reference check (${table})`, error);
  return new Set(
    ((data ?? []) as { id: string }[]).map((r) => r.id.toLowerCase())
  );
}

/**
 * 400 `invalid_reference` quando um id citado não é desta conta (sem
 * dizer se existe em outra). `contactIdsForTags` e
 * `contactIdsForCustomField` não filtram conta — `contactsByIds` filtra
 * depois, então não há vazamento —, mas um filtro com id alheio é sempre
 * engano do cliente, e "audiência vazia" na hora do envio esconderia isso.
 */
async function assertReferences(
  ctx: ServiceCtx,
  input: {
    channelId?: string | null;
    audience?: FilterAudience;
    variables?: VariableMap;
    headerMediaUrl?: string | null;
  }
): Promise<void> {
  const refs: { path: string; kind: string; id: string }[] = [];
  // Mídia do cabeçalho num bucket privado nosso é assinada com
  // service_role no envio (resolveMediaUrlForServer): sem esta trava,
  // uma chave poderia mandar à Meta um arquivo de outra conta
  // (SPEC 090 F8). URL externa passa como está.
  const media = input.headerMediaUrl
    ? resolveMediaRef(input.headerMediaUrl)
    : null;
  if (media?.kind === 'storage') {
    // Q-20: `storagePathInAccount` também recusa `%`, `\` e controle, que
    // o parser de URL do `fetch` transforma em `..` ou `/` depois desta
    // checagem (`account-<minha>/%2e%2e/account-<outra>/…`).
    const owned = storagePathInAccount(media.path, ctx.accountId);
    if (!owned) {
      throw invalidReference([
        { path: 'header_media_url', kind: 'media', id: media.path },
      ]);
    }
  }
  if (input.channelId) {
    refs.push({ path: 'channel_id', kind: 'channel', id: input.channelId });
  }
  const a = input.audience;
  a?.tagIds?.forEach((id, i) =>
    refs.push({ path: `audience.tag_ids[${i}]`, kind: 'tag', id })
  );
  a?.excludeTagIds?.forEach((id, i) =>
    refs.push({ path: `audience.exclude_tag_ids[${i}]`, kind: 'tag', id })
  );
  if (a?.customField) {
    refs.push({
      path: 'audience.custom_field.field_id',
      kind: 'custom_field',
      id: a.customField.fieldId,
    });
  }
  for (const [key, v] of Object.entries(input.variables ?? {})) {
    if (v.type === 'custom_field') {
      refs.push({
        path: `template_variables.${key}.value`,
        kind: 'custom_field',
        id: v.value,
      });
    }
  }
  if (refs.length === 0) return;

  const ofKind = (kind: string) =>
    refs.filter((r) => r.kind === kind).map((r) => r.id);
  const [channels, tags, fields] = await Promise.all([
    idsInAccount(ctx, 'channels', ofKind('channel')),
    idsInAccount(ctx, 'tags', ofKind('tag')),
    idsInAccount(ctx, 'custom_fields', ofKind('custom_field')),
  ]);
  const known = {
    channel: channels,
    tag: tags,
    custom_field: fields,
  } as Record<string, Set<string>>;
  const bad = refs.filter((r) => !known[r.kind].has(r.id.toLowerCase()));
  if (bad.length > 0) throw invalidReference(bad);
}

/**
 * O template existe nesta conta (qualquer WABA). Rascunho não decide o
 * número que envia — a checagem pelo WABA do canal é do `schedule`/`send`
 * (e do `PATCH` de um agendado), como no `stageAudience` do painel.
 */
async function assertTemplateInAccount(
  ctx: ServiceCtx,
  name: string,
  language: string
): Promise<{ category: string | null }> {
  const { data, error } = await ctx.db
    .from('message_templates')
    .select('id, category')
    .eq('account_id', ctx.accountId)
    .eq('name', name)
    .eq('language', language)
    .limit(1);
  if (error) throw internalError('broadcast template read failed', error);
  const row = (data as { category?: string | null }[] | null)?.[0];
  if (!row) {
    throw new ServiceError(
      'template_not_found',
      'Template not found for this account.',
      400
    );
  }
  return { category: row.category ?? null };
}

/**
 * O que o envio vai conferir de novo, sem gravar: conta pode disparar,
 * canal (o escolhido ou o padrão) conectado, template do WABA desse canal.
 * Usado no `dry_run` de `schedule`/`send` e no `PATCH` de um agendado
 * (que já passou por isto ao agendar).
 */
async function preflightSend(
  ctx: ServiceCtx,
  input: { channelId: string | null; templateName: string; language: string }
): Promise<{ channelId: string; category: string | null }> {
  return mapBroadcastErrors(async () => {
    await assertAccountCanBroadcast(ctx.db, ctx.accountId);
    const { channel, config } = await resolveCloudConfig(
      ctx.db,
      ctx.accountId,
      input.channelId
    );
    const wabaId = (config.waba_id as string | null | undefined) ?? null;
    await assertBroadcastTemplateChannel(ctx.db, {
      accountId: ctx.accountId,
      channelId: channel.id,
      templateName: input.templateName,
      templateLanguage: input.language,
      channelWabaId: wabaId,
    });
    const template = await findTemplateRowForWaba(ctx.db, {
      accountId: ctx.accountId,
      name: input.templateName,
      language: input.language,
      wabaId,
    });
    if (!template) {
      throw new BroadcastError(
        'template_not_found',
        'Template not found for this number.',
        400
      );
    }
    return {
      channelId: channel.id,
      category: (template.category as string | null) ?? null,
    };
  });
}

// ------------------------------------------------------------
// Atividade e trilha
// ------------------------------------------------------------

async function record(
  ctx: ServiceCtx,
  action: ActivityAction,
  row: Pick<BroadcastRow, 'id' | 'name'>,
  metadata?: Record<string, unknown>
): Promise<void> {
  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    resourceType: 'broadcast',
    action,
    resourceId: row.id,
    resourceLabel: row.name,
    actor: toActivityActor(ctx.actor),
    source: { table: 'broadcasts', id: row.id },
    metadata,
  });
}

/**
 * `broadcast_audit_log` + atividade. Chamado pela API: `actorUserId` fica
 * nulo (a chave não é uma pessoa) e o ator da atividade é a chave.
 */
async function audit(
  ctx: ServiceCtx,
  entry: Omit<BroadcastAuditEntry, 'accountId' | 'actorUserId' | 'actor'>
): Promise<void> {
  await logBroadcastAudit(ctx.db, {
    ...entry,
    accountId: ctx.accountId,
    actorUserId: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    actor: toActivityActor(ctx.actor),
    details: {
      ...(entry.details ?? {}),
      ...(ctx.actor.kind === 'api'
        ? { via: 'api', api_key_id: ctx.actor.apiKeyId }
        : {}),
    },
  });
}

// ------------------------------------------------------------
// Rascunho: criar, editar, apagar
// ------------------------------------------------------------

export interface DraftPreview {
  name: string;
  template_name: string;
  template_language: string;
  channel_id: string | null;
  audience: 'filter' | 'recipients';
  /** Quantos sairiam hoje (opt-out e número morto descontados); `null`
   *  quando não dá para saber. */
  estimated_recipients: number | null;
}

/**
 * Quantos sairiam hoje. NÃO usa `estimateAudience` para filtro: ela conta
 * pela RLS da sessão (o painel), sem `account_id`, e aqui `ctx.db` é
 * service_role — `all` contaria os contatos de TODAS as contas (e o
 * dry run do `send` acusaria `messaging_limit_exceeded` falso). Usa a
 * mesma resolução escopada do envio (`resolveAudienceContacts`, só
 * leitura para filtro) e as mesmas exclusões (opt-out pela categoria,
 * número morto). `staged` fica com a RPC da triagem: ela conta as linhas
 * desta linha, cujo id já foi conferido na conta.
 */
async function estimateFilter(
  ctx: ServiceCtx,
  audience: AudienceConfig,
  category: string | null
): Promise<number | null> {
  try {
    if (audience.type === 'staged') {
      return await estimateAudience(ctx.db, audience, {
        excludeOptedOut: excludesOptedOut(category),
        excludeInvalidWhatsapp: true,
      });
    }
    // `csv` materializaria contatos: nunca numa estimativa.
    if (audience.type === 'csv') return null;
    const contacts = await resolveAudienceContacts(ctx.db, {
      accountId: ctx.accountId,
      userId: auditUserIdOf(ctx.actor),
      audience,
    });
    const applyOptOut = excludesOptedOut(category);
    return contacts.filter(
      (c) => !(applyOptOut && isOptedOut(c)) && !isWhatsappInvalid(c)
    ).length;
  } catch (err) {
    console.error('[broadcasts/service] estimate failed:', err);
    return null;
  }
}

/**
 * Cria um RASCUNHO (nunca envia). Com `audience` (filtro), a linha guarda
 * o filtro e a audiência é resolvida no envio. Com `recipients`, os
 * telefones vão para `broadcast_audience_staging` pelo mesmo
 * `stageAudience` da importação de planilha do painel — o rascunho fica
 * igual a um importado, e o envio cria o contato que faltar (respeitando
 * a quota de contatos). O anti-fadiga do painel vale igual: quem recebeu
 * marketing dentro do cooldown da conta entra desmarcado.
 */
export async function createBroadcastDraft(
  ctx: ServiceCtx,
  input: DraftCreateInput
): Promise<WriteOutcome<BroadcastRow | WrittenRef, DraftPreview>> {
  if (!input.audience === !input.recipients) {
    throw badRequestError("Send exactly one of 'audience' or 'recipients'");
  }
  await assertReferences(ctx, input);
  const { category } = await assertTemplateInAccount(
    ctx,
    input.templateName,
    input.templateLanguage
  );

  const name = input.name?.trim() || input.templateName;
  const channelId = input.channelId ?? null;
  const preview: DraftPreview = {
    name,
    template_name: input.templateName,
    template_language: input.templateLanguage,
    channel_id: channelId,
    audience: input.audience ? 'filter' : 'recipients',
    estimated_recipients: input.audience
      ? ctx.dryRun
        ? await estimateFilter(ctx, input.audience, category)
        : null
      : (input.recipients?.length ?? 0),
  };

  return commitWrite(ctx, preview, async () => {
    const { data, error } = await ctx.db
      .from('broadcasts')
      .insert({
        user_id: auditUserIdOf(ctx.actor),
        account_id: ctx.accountId,
        name,
        template_name: input.templateName,
        template_language: input.templateLanguage,
        template_variables: input.variables,
        audience_filter: input.audience
          ? persistableAudience(input.audience)
          : null,
        header_media_url: input.headerMediaUrl?.trim() || null,
        channel_id: channelId,
        channel_source: channelId ? 'resource' : 'default',
        status: 'draft',
        total_recipients: 0,
      })
      .select('id')
      .single();
    if (error || !data) throw internalError('broadcast draft insert', error);
    const id = (data as { id: string }).id;

    if (input.recipients) {
      try {
        await mapBroadcastErrors(() =>
          stageAudience(ctx.db, {
            accountId: ctx.accountId,
            userId: auditUserIdOf(ctx.actor),
            templateName: input.templateName,
            templateLanguage: input.templateLanguage,
            audience: {
              type: 'csv',
              rows: input.recipients!.map((phone, i) => ({
                phone,
                sourceRow: i + 1,
              })),
              invalidRows: [],
            },
            canCreateTags: false,
            // Restage da linha recém-criada: grava as linhas e o marcador
            // `csv` sem criar uma segunda linha (SPEC 070 §5.2).
            draftId: id,
          })
        );
      } catch (err) {
        // Rascunho sem audiência é lixo na lista: desfaz a linha.
        await ctx.db
          .from('broadcasts')
          .delete()
          .eq('id', id)
          .eq('account_id', ctx.accountId);
        throw err;
      }
    }

    await record(
      ctx,
      'broadcast.created',
      { id, name },
      { audience: input.audience ? input.audience.type : 'recipients' }
    );
    // Gravado: a releitura não pode virar 500 (Q-22).
    return readAfterWrite('broadcast', id, () => readBack(ctx, id));
  });
}

export interface PatchPreview {
  id: string;
  status: BroadcastStatus;
  changes: Record<string, unknown>;
}

/**
 * Edita um rascunho ou um agendado (P-12): nome, template, canal,
 * variáveis, mídia e — só em rascunho com audiência por filtro — a
 * audiência. O `UPDATE` exige o MESMO status lido (`draft` ou
 * `scheduled`): se o cron reivindicou o agendado no meio, nada muda e a
 * resposta é 409.
 */
export async function updateBroadcastDraft(
  ctx: ServiceCtx,
  input: { id: string; patch: DraftPatch }
): Promise<WriteOutcome<BroadcastRow | WrittenRef, PatchPreview>> {
  const row = await loadRow(ctx, input.id);
  if (!row) throw notFound(RESOURCE);
  assertOperable(row);
  assertStatus(row, ['draft', 'scheduled']);
  assertPlainCampaign(row);
  // O estado lido AGORA é a condição do UPDATE, fixado antes de qualquer
  // espera (o preflight abaixo vai à rede).
  const fromStatus = row.status;

  const p = input.patch;
  if (p.audience) {
    const staged = isStagedAudience(row, await hasStagedRows(ctx, row.id));
    if (row.status === 'scheduled' || staged) {
      throw new ServiceError(
        'staged_audience',
        row.status === 'scheduled'
          ? 'The audience of a scheduled broadcast cannot change: unschedule it first.'
          : 'This draft has a triaged recipient list; its audience cannot be replaced through the API.',
        409,
        { status: row.status }
      );
    }
  }

  await assertReferences(ctx, p);

  const templateName = p.templateName ?? row.template_name;
  const language = p.templateLanguage ?? row.template_language ?? 'en_US';
  const channelId =
    p.channelId === undefined ? row.channel_id : (p.channelId ?? null);
  const templateOrChannelChanged =
    p.templateName !== undefined ||
    p.templateLanguage !== undefined ||
    p.channelId !== undefined;
  if (templateOrChannelChanged) {
    if (row.status === 'scheduled') {
      // Já passou por isto ao agendar; a troca precisa passar de novo.
      await preflightSend(ctx, { channelId, templateName, language });
    } else {
      await assertTemplateInAccount(ctx, templateName, language);
    }
  }

  const changes: Record<string, unknown> = {};
  if (p.name !== undefined) changes.name = p.name.trim() || templateName;
  if (p.templateName !== undefined) changes.template_name = p.templateName;
  if (p.templateLanguage !== undefined) {
    changes.template_language = p.templateLanguage;
  }
  if (p.channelId !== undefined) {
    changes.channel_id = channelId;
    changes.channel_source = channelId ? 'resource' : 'default';
  }
  if (p.variables !== undefined) changes.template_variables = p.variables;
  if (p.headerMediaUrl !== undefined) {
    changes.header_media_url = p.headerMediaUrl?.trim() || null;
  }
  if (p.audience !== undefined) {
    changes.audience_filter = persistableAudience(p.audience);
  }
  if (Object.keys(changes).length === 0) {
    throw badRequestError('Nothing to update: send at least one field');
  }

  return commitWrite(
    ctx,
    { id: row.id, status: fromStatus, changes },
    async () => {
      const { data, error } = await ctx.db
        .from('broadcasts')
        .update(changes)
        .eq('id', row.id)
        .eq('account_id', ctx.accountId)
        .eq('status', fromStatus)
        .select('id')
        .maybeSingle();
      if (error) throw internalError('broadcast update failed', error);
      if (!data) throw await lostRace(ctx, row.id);
      // Gravado: a releitura não pode virar 500 (Q-22, Q-26).
      const updated = await readAfterWrite('broadcast', row.id, () =>
        readBack(ctx, row.id)
      );
      const label = isWrittenRef(updated)
        ? {
            id: row.id,
            name: (changes.name as string | undefined) ?? row.name,
          }
        : updated;
      await record(ctx, 'broadcast.updated', label, {
        fields: Object.keys(changes).filter((k) => k !== 'channel_source'),
        status: fromStatus,
      });
      return updated;
    }
  );
}

/**
 * Apaga um RASCUNHO (M-10: disparo enviado é histórico). Variante A de um
 * A/B leva a B pela FK; as linhas de triagem também vão em cascata (045).
 */
export async function deleteBroadcastDraft(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<WriteOutcome<{ id: string; deleted: true }, never>> {
  const row = await loadRow(ctx, input.id);
  if (!row) throw notFound(RESOURCE);
  assertOperable(row);
  assertStatus(row, ['draft']);

  const { data, error } = await ctx.db
    .from('broadcasts')
    .delete()
    .eq('id', row.id)
    .eq('account_id', ctx.accountId)
    .eq('status', 'draft')
    .select('id');
  if (error) throw internalError('broadcast delete failed', error);
  if (!Array.isArray(data) || data.length === 0) {
    throw await lostRace(ctx, row.id);
  }
  await record(ctx, 'broadcast.deleted', row, {
    ab_test: Boolean(row.variant_label),
  });
  return { dryRun: false, value: { id: row.id, deleted: true } };
}

// ------------------------------------------------------------
// Desagendar (M-10, P-10)
// ------------------------------------------------------------

const UNSCHEDULE_PATCH = {
  status: 'draft' as const,
  scheduled_at: null,
  scheduled_timezone: null,
  window_override: false,
};

/**
 * `scheduled` → `draft`, limpando hora, fuso e `window_override`.
 *
 * Corrida com o cron (inventário §2.2): o claim dele é `UPDATE … SET
 * status = 'sending' WHERE status = 'scheduled'`; este é o mesmo `WHERE`.
 * O Postgres serializa a linha e só um casa. Se o cron venceu, este
 * `UPDATE` não acha nada e a resposta é 409 com o status atual
 * (`sending`): o cliente fica sabendo que a campanha saiu.
 *
 * A/B: a variante A primeiro. O cron só reivindica a B depois de ter a A
 * (`cron/route.ts`), então, com a A desagendada, a B não sai mais; ela é
 * desagendada em seguida pelo mesmo `WHERE status = 'scheduled'`.
 */
export async function unscheduleBroadcast(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<BroadcastRow | WrittenRef> {
  const row = await loadRow(ctx, input.id);
  if (!row) throw notFound(RESOURCE);
  assertOperable(row);
  assertStatus(row, ['scheduled']);

  const { data, error } = await ctx.db
    .from('broadcasts')
    .update(UNSCHEDULE_PATCH)
    .eq('id', row.id)
    .eq('account_id', ctx.accountId)
    .eq('status', 'scheduled')
    .select('id')
    .maybeSingle();
  if (error) throw internalError('broadcast unschedule failed', error);
  if (!data) throw await lostRace(ctx, row.id);

  if (row.variant_label === 'A') {
    const { error: bError } = await ctx.db
      .from('broadcasts')
      .update(UNSCHEDULE_PATCH)
      .eq('parent_broadcast_id', row.id)
      .eq('account_id', ctx.accountId)
      .eq('status', 'scheduled');
    if (bError) {
      // A não sai mais (o cron só pega a B depois da A); a B fica
      // `scheduled` órfã até alguém apagar a A. Loga e segue.
      console.error(
        '[broadcasts/service] unschedule variant B failed:',
        bError.code ?? 'unknown'
      );
    }
  }

  await audit(ctx, {
    event: 'canceled',
    broadcastId: row.id,
    broadcastName: row.name,
    templateName: row.template_name,
    scheduledAt: row.scheduled_at,
    details: { reason: 'unscheduled', ab_test: Boolean(row.variant_label) },
  });
  // Desagendado: a releitura não pode virar 500 (Q-26).
  return readAfterWrite('broadcast', row.id, () => readBack(ctx, row.id));
}

// ------------------------------------------------------------
// Agendar e lançar
// ------------------------------------------------------------

interface DispatchableDraft {
  row: BroadcastRow;
  input: DashboardBroadcastInput;
}

/** O rascunho, conferido, na forma que o caminho do painel consome. */
async function loadDispatchableDraft(
  ctx: ServiceCtx,
  id: string
): Promise<DispatchableDraft> {
  const row = await loadRow(ctx, id);
  if (!row) throw notFound(RESOURCE);
  assertOperable(row);
  assertStatus(row, ['draft']);
  assertPlainCampaign(row);

  const audience = draftAudienceOf(row, await hasStagedRows(ctx, row.id));
  if (!audience) {
    throw notOperable(
      row,
      'no_audience',
      'This draft has no audience: set one with PATCH (audience) first.'
    );
  }
  const variables = parseVariableMap(row.template_variables);
  if (!variables) {
    throw notOperable(
      row,
      'malformed_variables',
      'This draft has malformed template variables: fix them with PATCH first.'
    );
  }

  return {
    row,
    input: {
      name: row.name,
      templateName: row.template_name,
      templateLanguage: row.template_language || 'en_US',
      audience,
      variables,
      headerMediaUrl: row.header_media_url ?? undefined,
      channelId: row.channel_id ?? undefined,
    },
  };
}

function windowBlocked(instant: Date, timeZone: string): ServiceError | null {
  if (isWithinSendWindow(instant, timeZone)) return null;
  const suggested = nextWindowOpening(instant, timeZone).toISOString();
  return new ServiceError(
    'outside_send_window',
    `Outside the allowed send window (weekdays ${describeSendWindow()}, ${timeZone}). Next opening: ${suggested}.`,
    409,
    {
      window: describeSendWindow(),
      time_zone: timeZone,
      suggested_at: suggested,
    }
  );
}

async function auditBlockedWindow(
  ctx: ServiceCtx,
  row: BroadcastRow,
  blocked: ServiceError,
  scheduledAt: string | null
): Promise<void> {
  await audit(ctx, {
    event: 'blocked_window',
    broadcastId: row.id,
    broadcastName: row.name,
    templateName: row.template_name,
    scheduledAt,
    details: {
      time_zone: blocked.details?.time_zone,
      window: blocked.details?.window,
      suggested_at: blocked.details?.suggested_at,
    },
  });
}

export interface ScheduleInput {
  id: string;
  scheduledAt: Date;
  timeZone: string;
  windowOverride: boolean;
}

export interface SchedulePreview {
  broadcast_id: string;
  status: 'scheduled';
  scheduled_at: string;
  time_zone: string;
  window_override: boolean;
  channel_id: string;
}

/**
 * `draft` → `scheduled` pelo `scheduleDashboardBroadcast` do painel, que
 * adota a linha com `WHERE status = 'draft'`. Não resolve audiência nem
 * cota agora: o cron faz isso na hora do envio, como no painel.
 */
export async function scheduleBroadcastDraft(
  ctx: ServiceCtx,
  input: ScheduleInput
): Promise<WriteOutcome<BroadcastRow | WrittenRef, SchedulePreview>> {
  const delta = input.scheduledAt.getTime() - Date.now();
  if (delta < MIN_SCHEDULE_AHEAD_MS) {
    throw new ServiceError(
      'schedule_in_past',
      "'scheduled_at' must be at least a minute in the future",
      400
    );
  }
  if (delta > MAX_SCHEDULE_AHEAD_MS) {
    throw new ServiceError(
      'schedule_too_far',
      "'scheduled_at' is further ahead than 90 days",
      400
    );
  }

  const { row, input: draft } = await loadDispatchableDraft(ctx, input.id);

  if (!input.windowOverride) {
    const blocked = windowBlocked(input.scheduledAt, input.timeZone);
    if (blocked) {
      if (!ctx.dryRun) {
        await auditBlockedWindow(
          ctx,
          row,
          blocked,
          input.scheduledAt.toISOString()
        );
      }
      throw blocked;
    }
  }

  const { channelId } = await preflightSend(ctx, {
    channelId: row.channel_id,
    templateName: draft.templateName,
    language: draft.templateLanguage,
  });

  const preview: SchedulePreview = {
    broadcast_id: row.id,
    status: 'scheduled',
    scheduled_at: input.scheduledAt.toISOString(),
    time_zone: input.timeZone,
    window_override: input.windowOverride,
    channel_id: channelId,
  };

  return commitWrite(ctx, preview, async () => {
    const scheduled = await mapBroadcastErrors(() =>
      scheduleDashboardBroadcast(ctx.db, {
        accountId: ctx.accountId,
        userId: auditUserIdOf(ctx.actor),
        input: draft,
        scheduledAt: input.scheduledAt,
        timeZone: input.timeZone,
        windowOverride: input.windowOverride,
        adoptBroadcastId: row.id,
        // Q-14: agenda o que foi lido (e conferido) acima, ou nada.
        expectedUpdatedAt: row.updated_at ?? undefined,
      })
    );
    await audit(ctx, {
      event: 'scheduled',
      broadcastId: scheduled.broadcastId,
      broadcastName: row.name,
      templateName: draft.templateName,
      scheduledAt: scheduled.scheduledAt,
      details: {
        time_zone: input.timeZone,
        window_override: input.windowOverride,
        audience_type: draft.audience.type,
      },
    });
    // Agendado: a releitura não pode virar 500 (Q-22).
    return readAfterWrite('broadcast', scheduled.broadcastId, () =>
      readBack(ctx, scheduled.broadcastId)
    );
  });
}

export interface SendInput {
  id: string;
  timeZone: string;
  windowOverride: boolean;
}

export interface SendPreview {
  broadcast_id: string;
  status: 'sending';
  channel_id: string;
  estimated_recipients: number | null;
  /** Teto por disparo do tier da Meta do número; `null` = sem teto. */
  batch_limit: number | null;
}

export interface SendResult {
  plan: DashboardBroadcastPlan;
  summary: {
    broadcast_id: string;
    status: 'sending';
    channel_id: string;
    total_recipients: number;
    accepted: number;
    rejected: number;
    excluded_opted_out: number;
    excluded_invalid_whatsapp: number;
  };
}

async function batchLimitOf(
  db: SupabaseClient,
  accountId: string,
  channelId: string | null
): Promise<number> {
  const quota = await loadAccountQuota(db, accountId, { channelId });
  return quota.configured
    ? quota.snapshot.batchLimit
    : Number.POSITIVE_INFINITY;
}

/**
 * `draft` → `sending` pelo `planDashboardBroadcast` do painel (adoção com
 * `WHERE status = 'draft'`: duas chamadas ao mesmo rascunho não enviam
 * duas vezes — a segunda dá 409). NÃO aceita `scheduled` (P-12). Nada sai
 * aqui: o fan-out é da rota, em `after()`, com o `plan` devolvido.
 */
export async function sendBroadcastDraft(
  ctx: ServiceCtx,
  input: SendInput
): Promise<WriteOutcome<SendResult, SendPreview>> {
  const { row, input: draft } = await loadDispatchableDraft(ctx, input.id);

  const now = new Date();
  if (!input.windowOverride) {
    const blocked = windowBlocked(now, input.timeZone);
    if (blocked) {
      if (!ctx.dryRun) await auditBlockedWindow(ctx, row, blocked, null);
      throw blocked;
    }
  }

  if (ctx.dryRun) {
    const { channelId, category } = await preflightSend(ctx, {
      channelId: row.channel_id,
      templateName: draft.templateName,
      language: draft.templateLanguage,
    });
    const limit = await batchLimitOf(ctx.db, ctx.accountId, channelId);
    const estimated = await estimateFilter(ctx, draft.audience, category);
    if (estimated !== null && Number.isFinite(limit) && estimated > limit) {
      throw new ServiceError(
        'messaging_limit_exceeded',
        `This broadcast targets about ${estimated} contacts but the number's messaging tier allows at most ${limit} per broadcast.`,
        409
      );
    }
    return {
      dryRun: true,
      wouldWrite: {
        broadcast_id: row.id,
        status: 'sending',
        channel_id: channelId,
        estimated_recipients: estimated,
        batch_limit: Number.isFinite(limit) ? limit : null,
      },
    };
  }

  const plan = await mapBroadcastErrors(async () =>
    planDashboardBroadcast(ctx.db, {
      accountId: ctx.accountId,
      userId: auditUserIdOf(ctx.actor),
      batchLimit: await batchLimitOf(ctx.db, ctx.accountId, row.channel_id),
      input: draft,
      canCreateTags: false,
      adoptBroadcastId: row.id,
      // Q-14: envia o que foi lido acima, ou nada (409 `invalid_state`).
      expectedUpdatedAt: row.updated_at ?? undefined,
    })
  );

  // Trilha ANTES do fan-out, como no painel: se o processo morrer no
  // meio do envio, o registro de que saiu (e por qual chave) já existe.
  await audit(ctx, {
    event: 'dispatched',
    broadcastId: plan.broadcastId,
    broadcastName: row.name,
    templateName: draft.templateName,
    totalRecipients: plan.totalRecipients,
    excludedOptedOut: plan.excludedOptedOut,
    details: {
      audience_type: draft.audience.type,
      accepted: plan.planned.length,
      rejected: plan.rejected,
      window_override: input.windowOverride,
      time_zone: input.timeZone,
      excluded_invalid_whatsapp: plan.excludedInvalidWhatsapp,
    },
  });

  return {
    dryRun: false,
    value: {
      plan,
      summary: {
        broadcast_id: plan.broadcastId,
        status: 'sending',
        channel_id: plan.channelId,
        total_recipients: plan.totalRecipients,
        accepted: plan.planned.length,
        rejected: plan.rejected,
        excluded_opted_out: plan.excludedOptedOut,
        excluded_invalid_whatsapp: plan.excludedInvalidWhatsapp,
      },
    },
  };
}
