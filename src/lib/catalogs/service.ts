// ============================================================
// Catálogos de apoio da conta (SPEC 090 F2, §4.7; escopo `account:read`).
//
// Somente leitura, sem item de plano. Uma automação que "adiciona a
// etiqueta X e move para a etapa Y" precisa desses ids, e o assistente
// do MCP não tem outro lugar de onde tirá-los.
//
// `ctx.db` é service_role na v1: toda consulta filtra `account_id`; as
// etapas de funil (sem a coluna) vêm embutidas no funil já filtrado.
// Listas curtas por natureza: sem paginação.
// ============================================================

import { isUuid } from '@/lib/api/uuid';
import { ASSIGNABLE_ACCOUNT_ROLES, type AccountRole } from '@/lib/auth/roles';
import { badRequestError, internalError } from '@/lib/service/errors';
import type { ServiceCtx } from '@/lib/service/types';
import {
  templatesForChannel,
  wabaIdOfChannel,
} from '@/lib/whatsapp/templates-for-channel';
import type { MessageTemplate } from '@/types';

// ------------------------------------------------------------
// Templates
// ------------------------------------------------------------

export interface CatalogTemplate {
  id: string;
  name: string;
  language: string | null;
  category: string;
  /** WABA dono; `null` = legado (anterior à 072), vale para qualquer canal. */
  waba_id: string | null;
  header_type: string | null;
  /** Texto do cabeçalho quando `header_type` é `text`. */
  header_text: string | null;
  body_text: string;
  footer_text: string | null;
  buttons: unknown[];
}

const TEMPLATE_COLUMNS =
  'id, name, language, category, waba_id, header_type, header_content, body_text, footer_text, buttons, status';

function toCatalogTemplate(t: MessageTemplate): CatalogTemplate {
  return {
    id: t.id,
    name: t.name,
    language: t.language ?? null,
    category: t.category,
    waba_id: t.waba_id ?? null,
    header_type: t.header_type ?? null,
    header_text: t.header_type === 'text' ? (t.header_content ?? null) : null,
    body_text: t.body_text,
    footer_text: t.footer_text ?? null,
    buttons: Array.isArray(t.buttons) ? t.buttons : [],
  };
}

/**
 * Templates APROVADOS. Com `channelId`, só os que o canal pode enviar
 * (`templatesForChannel`: os do WABA do canal mais os legados). Canal
 * QRCode não envia template da Meta: lista vazia. Canal inexistente
 * nesta conta (ou id malformado) = 400.
 */
export async function listTemplates(
  ctx: ServiceCtx,
  input: { channelId?: string | null } = {}
): Promise<CatalogTemplate[]> {
  const channelId = input.channelId?.trim() || null;
  let channelType: string | null = null;
  if (channelId) {
    if (!isUuid(channelId)) {
      throw badRequestError("'channel_id' must be a channel id (UUID)");
    }
    const { data: channel, error } = await ctx.db
      .from('channels')
      .select('id, type')
      .eq('id', channelId)
      .eq('account_id', ctx.accountId)
      .maybeSingle();
    if (error) throw internalError('channel lookup failed', error);
    if (!channel) {
      throw badRequestError(
        "'channel_id' does not match a channel of this account"
      );
    }
    channelType = channel.type as string;
    if (channelType !== 'whatsapp_cloud') return [];
  }

  const { data, error } = await ctx.db
    .from('message_templates')
    .select(TEMPLATE_COLUMNS)
    .eq('account_id', ctx.accountId)
    .eq('status', 'APPROVED')
    .order('name', { ascending: true });
  if (error) throw internalError('templates list failed', error);
  let rows = (data ?? []) as unknown as MessageTemplate[];

  if (channelId) {
    const wabaId = await wabaIdOfChannel(ctx.db, ctx.accountId, channelId);
    rows = templatesForChannel(rows, wabaId);
  }
  return rows.map(toCatalogTemplate);
}

// ------------------------------------------------------------
// Etiquetas, campos personalizados
// ------------------------------------------------------------

export interface CatalogTag {
  id: string;
  name: string;
  color: string;
}

export async function listTags(ctx: ServiceCtx): Promise<CatalogTag[]> {
  const { data, error } = await ctx.db
    .from('tags')
    .select('id, name, color')
    .eq('account_id', ctx.accountId)
    .order('name', { ascending: true });
  if (error) throw internalError('tags list failed', error);
  return ((data ?? []) as CatalogTag[]).map((t) => ({
    id: t.id,
    name: t.name,
    color: t.color,
  }));
}

export interface CatalogCustomField {
  id: string;
  name: string;
  type: string;
  options: Record<string, unknown> | null;
}

export async function listCustomFields(
  ctx: ServiceCtx
): Promise<CatalogCustomField[]> {
  const { data, error } = await ctx.db
    .from('custom_fields')
    .select('id, field_name, field_type, field_options')
    .eq('account_id', ctx.accountId)
    .order('field_name', { ascending: true });
  if (error) throw internalError('custom fields list failed', error);
  return (
    (data ?? []) as {
      id: string;
      field_name: string;
      field_type: string;
      field_options: Record<string, unknown> | null;
    }[]
  ).map((f) => ({
    id: f.id,
    name: f.field_name,
    type: f.field_type,
    options: f.field_options ?? null,
  }));
}

// ------------------------------------------------------------
// Funis
// ------------------------------------------------------------

export interface CatalogPipelineStage {
  id: string;
  name: string;
  position: number;
  color: string | null;
}

export interface CatalogPipeline {
  id: string;
  name: string;
  stages: CatalogPipelineStage[];
}

export async function listPipelines(
  ctx: ServiceCtx
): Promise<CatalogPipeline[]> {
  const { data, error } = await ctx.db
    .from('pipelines')
    .select('id, name, created_at, pipeline_stages(id, name, position, color)')
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: true });
  if (error) throw internalError('pipelines list failed', error);
  return (
    (data ?? []) as {
      id: string;
      name: string;
      pipeline_stages: CatalogPipelineStage[] | null;
    }[]
  ).map((p) => ({
    id: p.id,
    name: p.name,
    stages: [...(p.pipeline_stages ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((s) => ({
        id: s.id,
        name: s.name,
        position: s.position,
        color: s.color ?? null,
      })),
  }));
}

// ------------------------------------------------------------
// Membros atribuíveis
// ------------------------------------------------------------

export interface CatalogMember {
  /** `auth.users.id` — o que vai em `assigned_to` / `agent_id`. */
  user_id: string;
  name: string | null;
  role: AccountRole;
}

/**
 * Só quem pode ser dono de conversa (`ASSIGNABLE_ACCOUNT_ROLES`: owner,
 * admin, agent). Nunca o e-mail (§4.7): a chave de integração não
 * precisa dele para atribuir.
 */
export async function listMembers(ctx: ServiceCtx): Promise<CatalogMember[]> {
  const { data, error } = await ctx.db
    .from('profiles')
    .select('user_id, full_name, account_role')
    .eq('account_id', ctx.accountId)
    .in('account_role', ASSIGNABLE_ACCOUNT_ROLES)
    .order('full_name', { ascending: true });
  if (error) throw internalError('members list failed', error);
  return (
    (data ?? []) as {
      user_id: string;
      full_name: string | null;
      account_role: AccountRole;
    }[]
  ).map((m) => ({
    user_id: m.user_id,
    name: m.full_name?.trim() || null,
    role: m.account_role,
  }));
}
