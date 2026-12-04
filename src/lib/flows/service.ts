// ============================================================
// Serviço de fluxos (SPEC 090 F6, §4.6 e §5.1; inventário F0 §1.3).
//
// Uma regra, duas portas: as rotas internas `/api/flows/**` (sessão) e a
// API pública `/api/v1/flows/**` (chave de API, service_role) chamam estas
// funções com um `ServiceCtx`. Nada de `NextResponse`, papel ou item de
// plano aqui: a rota autentica, confere `flows_enabled` (v1) e traduz o
// `ServiceError` (`toApiV1Response` na v1, `toFlowsInternalResponse` na
// interna, que mantém o JSON de hoje).
//
// Tenancy: com a chave, o `db` é service_role e nada mais escopa a conta.
// Por isso TODA consulta a `flows` filtra `account_id = ctx.accountId`
// (inclusive UPDATE e DELETE por id), fluxo de outra conta é 404, e
// `flow_nodes` / `flow_runs` só são tocados depois de o fluxo ser
// carregado na conta. Nenhuma RPC, gatilho ou policy daqui depende de
// `auth.uid()`.
//
// Atividade: `flow.activated` / `flow.deactivated` para os dois atores
// (o painel já gravava). `flow.created/updated/deleted` (§4.8) só para o
// ator `api`: o editor do painel salva a cada mudança e o feed dele não
// muda nesta fase (`recordApiFlowActivity`).
//
// P-11: `saveFlow` com `validateWhenActive` valida o GRAFO de um fluxo
// ativo antes de gravar (422 `validation_failed`). A rota interna não liga
// a opção (comportamento de hoje: rascunho e ativo aceitam qualquer grafo);
// a v1 liga.
//
// Q-12/Q-13 (migração 114): `saveFlow` grava cabeçalho e nós pela RPC
// `flow_nodes_replace_for_account`, numa transação, com o fluxo travado e
// o status lido conferido (mudou → 409 `invalid_state`); a RPC sempre sobe
// `updated_at`. Ativar é um UPDATE condicionado ao status e ao
// `updated_at` lidos: quem gravou o grafo depois da leitura derruba a
// ativação (409), e o cliente relê. Sem a 114, a gravação responde 503.
// ============================================================

import { recordActivity } from '@/lib/activity/record';
import { validationMessage, type ValidationIssue } from '@/lib/api/v1/dry-run';
import {
  loadScopedChannel,
  scopedChannelError,
  type ScopedChannel,
} from '@/lib/channels/scoped-channel';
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
  throwIfQuota,
} from '@/lib/service/errors';
import {
  FLOW_CHANGED_MESSAGE,
  replaceRpcError,
} from '@/lib/service/replace-rpc';
import {
  ServiceError,
  type ServiceCtx,
  type WriteOutcome,
} from '@/lib/service/types';

import { getFlowTemplate, listFlowTemplates } from './templates';
import type { FlowNodeRow, FlowRow } from './types';
import {
  validateFlowChannel,
  validateFlowForActivation,
  type ValidationIssue as FlowIssue,
} from './validate';

// ------------------------------------------------------------
// Tipos de entrada
// ------------------------------------------------------------

export const FLOW_TRIGGER_TYPES = [
  'keyword',
  'first_inbound_message',
  'manual',
] as const;
export type FlowTriggerType = (typeof FLOW_TRIGGER_TYPES)[number];

export const FLOW_STATUSES = ['draft', 'active', 'archived'] as const;
export type FlowStatus = (typeof FLOW_STATUSES)[number];

/** Nó como o editor (e a API) o manda: sem `id` nem `flow_id`. */
export interface FlowNodeInput {
  node_key: string;
  node_type: string;
  config: Record<string, unknown>;
  position_x?: number;
  position_y?: number;
}

export interface CreateFlowInput {
  name?: string;
  description?: string | null;
  trigger_type?: FlowTriggerType;
  trigger_config?: Record<string, unknown>;
  /** Clona nome, gatilho, `entry_node_id` e nós do modelo. `name` do
   *  corpo, se houver, vence o do modelo. */
  template_slug?: string;
  /** SPEC 065 D-6 — `null`/ausente = vale para todos os canais. */
  channel_id?: string | null;
}

export interface SaveFlowBody {
  name?: string;
  description?: string | null;
  trigger_type?: FlowTriggerType;
  trigger_config?: Record<string, unknown>;
  entry_node_id?: string | null;
  fallback_policy?: Record<string, unknown>;
  /** SPEC 065 D-6 — `null` explícito volta a valer para todos os canais. */
  channel_id?: string | null;
  /** Ausente = só o cabeçalho; presente = substitui o grafo inteiro. */
  nodes?: FlowNodeInput[];
}

export interface SaveFlowInput {
  id: string;
  /** Corpo já lido como JSON; `null` = JSON inválido (400). */
  body: unknown;
  /** P-11: num fluxo ATIVO, valida o grafo resultante antes de gravar e
   *  recusa com 422. A v1 liga; a rota interna, por ora, não. */
  validateWhenActive?: boolean;
}

export interface FlowWithNodes {
  flow: FlowRow;
  nodes: FlowNodeRow[];
}

/** Linha de `flow_nodes` que será inserida (dry run: sem `flow_id`). */
export type NewFlowNode = Omit<FlowNodeInput, 'position_x' | 'position_y'> & {
  position_x?: number;
  position_y?: number;
};

export interface FlowWritePreview {
  flow: Record<string, unknown>;
  /** `null` = o grafo não muda. */
  nodes: NewFlowNode[] | null;
}

// ------------------------------------------------------------
// Erros
// ------------------------------------------------------------

/**
 * `validation_failed` (422 na v1) com os problemas de `validate.ts`.
 * Guarda a lista original (`flowIssues`, com `severity`/`scope`/`field`),
 * o status e a mensagem da rota interna: o painel lê
 * `{ error, issues }` com 422 (ativar) ou 400 (canal inválido num `PUT`
 * de fluxo ativo), e isso não muda.
 */
export class FlowValidationError extends ServiceError {
  readonly flowIssues: FlowIssue[];
  readonly internalStatus: number;
  readonly internalMessage: string;

  constructor(
    flowIssues: FlowIssue[],
    opts: { internalStatus: number; internalMessage: string }
  ) {
    const blockers = flowIssues.filter((i) => i.severity === 'error');
    super('validation_failed', validationMessage(blockers.length), 422, {
      issues: blockers.map(toValidationIssue),
    });
    this.name = 'FlowValidationError';
    this.flowIssues = flowIssues;
    this.internalStatus = opts.internalStatus;
    this.internalMessage = opts.internalMessage;
  }
}

/**
 * Problema de `validate.ts` → `{ path, message }` da v1. O caminho aponta
 * para o corpo do `PUT`: `nodes[<node_key>].<campo>`, `trigger_config.<campo>`
 * ou o campo do fluxo (`name`, `entry_node_id`, `channel_id`).
 */
export function toValidationIssue(issue: FlowIssue): ValidationIssue {
  let base = '';
  if (issue.scope === 'node') {
    base = issue.node_key ? `nodes[${issue.node_key}]` : 'nodes';
  } else if (issue.scope === 'trigger') {
    base = 'trigger_config';
  }
  const path = [base, issue.field].filter(Boolean).join('.');
  return { path, message: issue.message };
}

/** Canal escolhido inexistente/alheio (400) ou leitura falhou (503), com o
 *  mesmo código e mensagem que as rotas já devolviam. */
function channelLookupError(reason: 'not_found' | 'read_failed'): ServiceError {
  const e = scopedChannelError(reason);
  return new ServiceError(e.body.code, e.body.error, e.status);
}

async function requireScopedChannel(
  ctx: ServiceCtx,
  channelId: string | null
): Promise<ScopedChannel | null> {
  const lookup = await loadScopedChannel(ctx.db, ctx.accountId, channelId);
  if (!lookup.ok) throw channelLookupError(lookup.reason);
  return lookup.channel;
}

// ------------------------------------------------------------
// Validação de forma do corpo (tipos; o grafo é do `validate.ts`)
// ------------------------------------------------------------

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function optionalString(body: Record<string, unknown>, key: string): void {
  const v = body[key];
  if (v !== undefined && typeof v !== 'string') {
    throw badRequestError(`${key} must be a string`);
  }
}

function optionalNullableString(
  body: Record<string, unknown>,
  key: string
): void {
  const v = body[key];
  if (v !== undefined && v !== null && typeof v !== 'string') {
    throw badRequestError(`${key} must be a string or null`);
  }
}

function optionalObject(body: Record<string, unknown>, key: string): void {
  const v = body[key];
  if (v !== undefined && !isRecord(v)) {
    throw badRequestError(`${key} must be an object`);
  }
}

function optionalTriggerType(body: Record<string, unknown>): void {
  const v = body.trigger_type;
  if (
    v !== undefined &&
    !(FLOW_TRIGGER_TYPES as readonly unknown[]).includes(v)
  ) {
    throw badRequestError(
      `trigger_type must be one of ${FLOW_TRIGGER_TYPES.map((t) => `'${t}'`).join(' | ')}`
    );
  }
}

function parseNodes(raw: unknown): FlowNodeInput[] {
  if (!Array.isArray(raw)) throw badRequestError('nodes must be an array');
  return raw.map((n, i) => {
    if (!isRecord(n)) throw badRequestError(`nodes[${i}] must be an object`);
    if (typeof n.node_key !== 'string' || !n.node_key) {
      throw badRequestError(`nodes[${i}].node_key must be a non-empty string`);
    }
    if (typeof n.node_type !== 'string' || !n.node_type) {
      throw badRequestError(`nodes[${i}].node_type must be a non-empty string`);
    }
    if (!isRecord(n.config)) {
      throw badRequestError(`nodes[${i}].config must be an object`);
    }
    for (const k of ['position_x', 'position_y'] as const) {
      if (n[k] !== undefined && !Number.isFinite(n[k])) {
        throw badRequestError(`nodes[${i}].${k} must be a number`);
      }
    }
    return n as unknown as FlowNodeInput;
  });
}

// ------------------------------------------------------------
// Leitura
// ------------------------------------------------------------

/** Carrega o fluxo NA CONTA, ou 404 (inexistente ou de outra conta). */
export async function requireFlow(
  ctx: ServiceCtx,
  id: string
): Promise<FlowRow> {
  return loadFlowInAccount<FlowRow>(ctx, id, '*');
}

/** Só a referência (id e nome), para quem não precisa da linha inteira. */
export async function requireFlowRef(
  ctx: ServiceCtx,
  id: string
): Promise<Pick<FlowRow, 'id' | 'name'>> {
  return loadFlowInAccount<Pick<FlowRow, 'id' | 'name'>>(ctx, id, 'id, name');
}

async function loadFlowInAccount<T>(
  ctx: ServiceCtx,
  id: string,
  columns: string
): Promise<T> {
  const { data, error } = await ctx.db
    .from('flows')
    .select(columns)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) throw internalError('flow load', error);
  if (!data) throw notFound('Flow');
  return data as unknown as T;
}

async function loadNodes(ctx: ServiceCtx, flowId: string) {
  const { data, error } = await ctx.db
    .from('flow_nodes')
    .select('*')
    .eq('flow_id', flowId)
    .order('created_at', { ascending: true });
  if (error) throw internalError('flow nodes load', error);
  return (data ?? []) as FlowNodeRow[];
}

/** Fluxos da conta, mais recentes primeiro. */
export async function listFlows(ctx: ServiceCtx): Promise<FlowRow[]> {
  const { data, error } = await ctx.db
    .from('flows')
    .select('*')
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false });
  if (error) throw internalError('flows list', error);
  return (data ?? []) as FlowRow[];
}

/** Um fluxo com os nós (ordem de criação). */
export async function getFlow(
  ctx: ServiceCtx,
  id: string
): Promise<FlowWithNodes> {
  const flow = await requireFlow(ctx, id);
  const nodes = await loadNodes(ctx, id);
  return { flow, nodes };
}

export const FLOW_RUN_COLUMNS =
  'id, status, current_node_key, started_at, last_advanced_at, ended_at, end_reason, vars, reprompt_count, contact:contacts(id, name, phone)';

export const FLOW_RUNS_DEFAULT_LIMIT = 50;

export interface FlowRunEvent {
  flow_run_id: string;
  event_type: string;
  node_key: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface FlowRunsResult {
  flow: { id: string; name: string };
  runs: Record<string, unknown>[];
  events: FlowRunEvent[];
}

/**
 * Execuções mais recentes de um fluxo, com a linha do tempo de cada uma.
 * Com o cliente de sessão, a RLS de `flow_runs` (039) ainda esconde as
 * execuções de conversas que o agente não acessa; com service_role, vê as
 * da conta inteira. Falha nos eventos não derruba a lista (sem timeline).
 */
export async function listFlowRuns(
  ctx: ServiceCtx,
  input: { id: string; limit?: number }
): Promise<FlowRunsResult> {
  const flow = await requireFlowRef(ctx, input.id);

  const { data: runs, error: runsErr } = await ctx.db
    .from('flow_runs')
    .select(FLOW_RUN_COLUMNS)
    .eq('flow_id', input.id)
    .eq('account_id', ctx.accountId)
    .order('started_at', { ascending: false })
    .limit(input.limit ?? FLOW_RUNS_DEFAULT_LIMIT);
  if (runsErr) throw internalError('flow runs list', runsErr);

  const runIds = (runs ?? []).map((r) => (r as { id: string }).id);
  let events: FlowRunEvent[] = [];
  if (runIds.length > 0) {
    const { data: evs, error: evsErr } = await ctx.db
      .from('flow_run_events')
      .select('flow_run_id, event_type, node_key, payload, created_at')
      .in('flow_run_id', runIds)
      .order('created_at', { ascending: true });
    if (evsErr) {
      console.error('[flows-runs] events fetch failed:', evsErr.code);
    } else if (evs) {
      events = evs as FlowRunEvent[];
    }
  }

  return {
    flow: { id: flow.id, name: flow.name },
    runs: (runs ?? []) as unknown as Record<string, unknown>[],
    events,
  };
}

// ------------------------------------------------------------
// Páginas da v1 (keyset por (coluna desc, id desc))
// ------------------------------------------------------------

export interface FlowPageInput {
  limit: number;
  /** `createdAt` é o valor da coluna de ordenação da lista (`created_at`
   *  nos fluxos, `started_at` nas execuções), já validado pelo cursor. */
  cursor: { createdAt: string; id: string } | null;
}

export interface FlowPage<T> {
  items: T[];
  hasMore: boolean;
}

function keyset(column: string, cursor: FlowPageInput['cursor']) {
  if (!cursor) return null;
  return `${column}.lt.${cursor.createdAt},and(${column}.eq.${cursor.createdAt},id.lt.${cursor.id})`;
}

/** Fluxos da conta em páginas, mais recentes primeiro (v1). */
export async function listFlowsPage(
  ctx: ServiceCtx,
  input: FlowPageInput & { status?: FlowStatus | null }
): Promise<FlowPage<FlowRow>> {
  let query = ctx.db
    .from('flows')
    .select('*')
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);
  if (input.status) query = query.eq('status', input.status);
  const filter = keyset('created_at', input.cursor);
  if (filter) query = query.or(filter);
  const { data, error } = await query;
  if (error) throw internalError('flows page', error);
  const rows = (data ?? []) as FlowRow[];
  return {
    items: rows.slice(0, input.limit),
    hasMore: rows.length > input.limit,
  };
}

/**
 * Colunas de uma execução na v1. Sem o contato embutido (nome e telefone)
 * e sem `vars` (o texto livre que o cliente digitou nos `collect_input`):
 * a chave de API lê o mínimo, e quem precisa do contato o busca por
 * `contact_id` com `contacts:read` (decisão da F6, menor exposição).
 */
export const API_FLOW_RUN_COLUMNS =
  'id, status, contact_id, conversation_id, current_node_key, reprompt_count, started_at, last_advanced_at, ended_at, end_reason';

export interface ApiFlowRun {
  id: string;
  status: string;
  contact_id: string | null;
  conversation_id: string | null;
  current_node_key: string | null;
  reprompt_count: number;
  started_at: string;
  last_advanced_at: string;
  ended_at: string | null;
  end_reason: string | null;
}

/** Execuções de um fluxo da conta, mais recentes primeiro (v1). */
export async function listFlowRunsPage(
  ctx: ServiceCtx,
  input: FlowPageInput & { id: string }
): Promise<FlowPage<ApiFlowRun>> {
  await requireFlowRef(ctx, input.id);
  let query = ctx.db
    .from('flow_runs')
    .select(API_FLOW_RUN_COLUMNS)
    .eq('flow_id', input.id)
    .eq('account_id', ctx.accountId)
    .order('started_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(input.limit + 1);
  const filter = keyset('started_at', input.cursor);
  if (filter) query = query.or(filter);
  const { data, error } = await query;
  if (error) throw internalError('flow runs page', error);
  const rows = (data ?? []) as unknown as ApiFlowRun[];
  return {
    items: rows.slice(0, input.limit),
    hasMore: rows.length > input.limit,
  };
}

export interface FlowTemplateSummary {
  slug: string;
  name: string;
  description: string;
  icon: string;
  trigger_type: FlowTriggerType;
  node_count: number;
}

/** Galeria rasa dos modelos (o corpo só sai ao clonar). Não depende de
 *  conta: os modelos são estáticos. */
export function flowTemplateSummaries(): FlowTemplateSummary[] {
  return listFlowTemplates().map((t) => ({
    slug: t.slug,
    name: t.name,
    description: t.description,
    icon: t.icon,
    trigger_type: t.trigger_type,
    node_count: t.nodes.length,
  }));
}

// ------------------------------------------------------------
// Criar
// ------------------------------------------------------------

/**
 * Cria um fluxo em RASCUNHO, vazio ou clonado de um modelo. Ordem das
 * recusas (a da rota de hoje): JSON → tipos → canal → modelo/nome.
 * O canal é conferido sempre: gravar canal de outra conta é vazamento de
 * tenancy, não problema de ativação.
 */
export async function createFlow(
  ctx: ServiceCtx,
  body: unknown
): Promise<WriteOutcome<FlowRow, FlowWritePreview>> {
  if (!body) throw badRequestError('Invalid JSON');
  const b = (isRecord(body) ? body : {}) as Record<string, unknown>;
  optionalString(b, 'name');
  optionalNullableString(b, 'description');
  optionalTriggerType(b);
  optionalObject(b, 'trigger_config');
  optionalString(b, 'template_slug');
  optionalNullableString(b, 'channel_id');
  const input = b as CreateFlowInput;

  const channelId = input.channel_id || null;
  await requireScopedChannel(ctx, channelId);

  const base = {
    user_id: auditUserIdOf(ctx.actor),
    account_id: ctx.accountId,
    status: 'draft' as const,
    channel_id: channelId,
  };

  if (input.template_slug) {
    const template = getFlowTemplate(input.template_slug);
    if (!template) {
      throw new ServiceError(
        'unknown_template',
        `Unknown template_slug "${input.template_slug}"`,
        400
      );
    }
    const row = {
      ...base,
      name: input.name?.trim() || template.name,
      description: template.description,
      trigger_type: template.trigger_type,
      trigger_config: template.trigger_config,
      entry_node_id: template.entry_node_id,
    };
    const nodes: NewFlowNode[] = template.nodes.map((n) => ({
      node_key: n.node_key,
      node_type: n.node_type,
      config: n.config as Record<string, unknown>,
    }));
    return commitWrite(ctx, { flow: row, nodes }, async () => {
      const flow = await insertFlow(ctx, row);
      if (nodes.length > 0) {
        const { error: nodesErr } = await ctx.db
          .from('flow_nodes')
          .insert(nodes.map((n) => ({ ...n, flow_id: flow.id })));
        if (nodesErr) {
          // Desfaz o fluxo pai: um modelo clonado pela metade não fica
          // como rascunho vazio. CASCADE leva os nós que tenham entrado.
          const { error: rollbackErr } = await ctx.db
            .from('flows')
            .delete()
            .eq('id', flow.id)
            .eq('account_id', ctx.accountId);
          if (rollbackErr) {
            console.error(
              '[flows] template clone rollback failed, empty draft left:',
              flow.id,
              rollbackErr.code
            );
          }
          throw internalError('flow template nodes insert', nodesErr);
        }
      }
      await recordApiFlowActivity(ctx, 'flow.created', flow, {
        template_slug: input.template_slug,
      });
      return flow;
    });
  }

  if (!input.name?.trim()) throw badRequestError('name is required');
  const row = {
    ...base,
    name: input.name.trim(),
    description: input.description ?? null,
    trigger_type: input.trigger_type ?? 'keyword',
    trigger_config: input.trigger_config ?? {},
  };
  return commitWrite(ctx, { flow: row, nodes: [] }, async () => {
    const flow = await insertFlow(ctx, row);
    await recordApiFlowActivity(ctx, 'flow.created', flow);
    return flow;
  });
}

/**
 * Criar, editar e apagar fluxo só entram no registro de atividade quando
 * quem pede é a API (SPEC 090 F6, como `form.updated` na F4): o editor do
 * painel salva a cada mudança e nunca registrou isso, e o feed do painel
 * não muda nesta fase. Fora do `write` do `commitWrite`, nunca roda em
 * dry run.
 */
async function recordApiFlowActivity(
  ctx: ServiceCtx,
  action: 'flow.created' | 'flow.updated' | 'flow.deleted',
  flow: Pick<FlowRow, 'id' | 'name'>,
  metadata?: Record<string, unknown>
): Promise<void> {
  if (ctx.actor.kind !== 'api') return;
  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    resourceType: 'flow',
    action,
    resourceId: flow.id,
    resourceLabel: flow.name ?? null,
    actor: toActivityActor(ctx.actor),
    metadata: Object.fromEntries(
      Object.entries(metadata ?? {}).filter(([, v]) => v !== undefined)
    ),
  });
}

async function insertFlow(
  ctx: ServiceCtx,
  row: Record<string, unknown>
): Promise<FlowRow> {
  const { data, error } = await ctx.db
    .from('flows')
    .insert(row)
    .select()
    .single();
  if (error || !data) {
    throwIfQuota(error);
    throw internalError('flow insert', error);
  }
  return data as FlowRow;
}

// ------------------------------------------------------------
// Salvar (o `PUT` do editor)
// ------------------------------------------------------------

/**
 * Substitui cabeçalho (nome, gatilho, entrada, fallback, canal) e, se
 * `nodes` vier, o grafo inteiro, numa transação só (RPC da 114, Q-12).
 *
 * Concorrência (Q-13): a RPC confere que o status ainda é o lido aqui (o
 * que decidiu validar ou não o grafo) e, quando a P-11 validou um fluxo
 * ativo, também o `updated_at` lido. Mudou no meio → 409 `invalid_state`.
 *
 * Canal: num fluxo ativo, canal inexistente ou `disabled` é recusado
 * (`FlowValidationError`, 400 na rota interna). Voltar um fluxo ativo para
 * "todos os números" (`channel_id: null`) dispara o gatilho da 075, que o
 * rebaixa para `draft`; a própria RPC o devolve a `active` na mesma
 * transação.
 */
export async function saveFlow(
  ctx: ServiceCtx,
  input: SaveFlowInput
): Promise<WriteOutcome<FlowWithNodes, FlowWritePreview>> {
  const { id } = input;
  const current = await requireFlow(ctx, id);

  if (!input.body) throw badRequestError('Invalid JSON');
  const b = (isRecord(input.body) ? input.body : {}) as Record<string, unknown>;
  optionalString(b, 'name');
  optionalNullableString(b, 'description');
  optionalTriggerType(b);
  optionalObject(b, 'trigger_config');
  optionalNullableString(b, 'entry_node_id');
  optionalObject(b, 'fallback_policy');
  optionalNullableString(b, 'channel_id');
  const nodes = b.nodes === undefined ? undefined : parseNodes(b.nodes);
  const body = b as SaveFlowBody;

  if (body.name !== undefined && !body.name.trim()) {
    throw badRequestError('name cannot be empty');
  }

  const patch: Record<string, unknown> = {};
  if (body.name !== undefined) patch.name = body.name.trim();
  if (body.description !== undefined) patch.description = body.description;
  if (body.trigger_type !== undefined) patch.trigger_type = body.trigger_type;
  if (body.trigger_config !== undefined) {
    patch.trigger_config = body.trigger_config;
  }
  if (body.entry_node_id !== undefined) {
    patch.entry_node_id = body.entry_node_id;
  }
  if (body.fallback_policy !== undefined) {
    patch.fallback_policy = body.fallback_policy;
  }

  // Um PUT não tem `status`: "continua ativo depois deste PUT" é "está
  // ativo agora".
  const isActive = current.status === 'active';
  if (body.channel_id !== undefined) {
    const channelId = body.channel_id || null;
    const channel = await requireScopedChannel(ctx, channelId);
    if (isActive) {
      const issues = validateFlowChannel(channelId, channel);
      if (issues.some((i) => i.severity !== 'warning')) {
        throw new FlowValidationError(issues, {
          internalStatus: 400,
          internalMessage: 'Cannot keep flow active with invalid channel',
        });
      }
    }
    patch.channel_id = channelId;
  }

  // P-11 — o grafo que ficaria ativo tem de ser ativável.
  const validatedActive = !!input.validateWhenActive && isActive;
  if (validatedActive) {
    const graph = nodes ?? (await loadNodes(ctx, id));
    const issues = validateFlowForActivation(
      {
        name: (patch.name as string | undefined) ?? current.name,
        trigger_type:
          (patch.trigger_type as FlowTriggerType | undefined) ??
          current.trigger_type,
        trigger_config:
          (patch.trigger_config as Record<string, unknown> | undefined) ??
          (current.trigger_config as Record<string, unknown>),
        entry_node_id:
          patch.entry_node_id !== undefined
            ? (patch.entry_node_id as string | null)
            : current.entry_node_id,
      },
      graph
    );
    if (issues.some((i) => i.severity === 'error')) {
      throw new FlowValidationError(issues, {
        internalStatus: 422,
        internalMessage: 'Cannot save an active flow with an invalid graph',
      });
    }
  }

  const newNodes = nodes?.map((n) => ({
    node_key: n.node_key,
    node_type: n.node_type,
    config: n.config,
    position_x: n.position_x ?? 0,
    position_y: n.position_y ?? 0,
  }));

  return commitWrite(
    ctx,
    { flow: { ...current, ...patch }, nodes: newNodes ?? null },
    async () => {
      const { error: rpcErr } = await ctx.db.rpc(
        'flow_nodes_replace_for_account',
        {
          p_account: ctx.accountId,
          p_flow: id,
          // O status com que este PUT decidiu (não) validar o grafo.
          p_expected_status: current.status,
          p_nodes: newNodes ?? null,
          p_patch: patch,
          // A P-11 validou o fluxo ativo INTEIRO (cabeçalho + grafo) como
          // estava lido: um PUT concorrente no meio derrubaria a validação.
          p_expected_updated_at: validatedActive ? current.updated_at : null,
        }
      );
      if (rpcErr) throw await flowWriteError(ctx, id, rpcErr, 'flow save');

      // O editor reconcilia o formulário com o estado gravado.
      const saved = await getFlow(ctx, id);
      // Um PUT que não muda nada não vira linha no feed.
      if (Object.keys(patch).length > 0 || newNodes !== undefined) {
        await recordApiFlowActivity(ctx, 'flow.updated', saved.flow, {
          fields: Object.keys(patch),
          nodes_replaced: newNodes !== undefined,
        });
      }
      return saved;
    }
  );
}

/**
 * O fluxo mudou entre a leitura e a escrita (ou sumiu): relê a linha NA
 * CONTA para responder 404 (apagado) ou 409 `invalid_state` com
 * `details.reason: 'modified'` (a convenção da v1 para "mudou no meio;
 * releia e repita") e o status atual em `details.status`.
 */
async function flowChangedError(
  ctx: ServiceCtx,
  id: string
): Promise<ServiceError> {
  const { data, error } = await ctx.db
    .from('flows')
    .select('status')
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) return invalidState(FLOW_CHANGED_MESSAGE, { reason: 'modified' });
  if (!data) return notFound('Flow');
  return invalidState(FLOW_CHANGED_MESSAGE, {
    status: (data as { status: string }).status,
    reason: 'modified',
  });
}

/** Erro da RPC de gravação do fluxo (114) → `ServiceError`. */
async function flowWriteError(
  ctx: ServiceCtx,
  id: string,
  error: { code?: string; message?: string },
  where: string
): Promise<ServiceError> {
  if (error.code === '55000') return flowChangedError(ctx, id);
  return replaceRpcError(error, 'Flow', where);
}

// ------------------------------------------------------------
// Status (ativar, rascunho, arquivar)
// ------------------------------------------------------------

/**
 * Troca o status. Ativar roda o validador completo (grafo + canal) e
 * recusa qualquer `error` (`FlowValidationError`, 422); rascunho e arquivo
 * são incondicionais. Registra `flow.activated` ou `flow.deactivated`.
 * O status é conferido antes da posse (ordem da rota de hoje).
 *
 * Q-13: ativar grava só se o fluxo ainda está como foi lido (mesmo status
 * e mesmo `updated_at`). Toda gravação de cabeçalho ou de nós sobe
 * `updated_at` (RPC da 114), então um `PUT` que entrou entre a leitura e a
 * ativação — inclusive entre ler o fluxo e ler os nós — faz o UPDATE não
 * pegar linha: 409 `invalid_state`, e o grafo validado é sempre o que fica
 * ativo. Sair de ativo (rascunho, arquivo) continua incondicional.
 */
export async function setFlowStatus(
  ctx: ServiceCtx,
  input: { id: string; status: unknown }
): Promise<WriteOutcome<FlowRow, FlowWritePreview>> {
  const status = input.status;
  if (
    typeof status !== 'string' ||
    !(FLOW_STATUSES as readonly string[]).includes(status)
  ) {
    throw badRequestError(
      "status must be one of 'draft' | 'active' | 'archived'"
    );
  }
  const next = status as FlowStatus;
  const flow = await requireFlow(ctx, input.id);

  if (next === 'active') {
    const nodes = await loadNodes(ctx, input.id);
    const channelId = flow.channel_id || null;
    const channel = await requireScopedChannel(ctx, channelId);
    const issues = [
      ...validateFlowForActivation(
        {
          name: flow.name,
          trigger_type: flow.trigger_type,
          trigger_config: flow.trigger_config as Record<string, unknown>,
          entry_node_id: flow.entry_node_id,
        },
        nodes
      ),
      ...validateFlowChannel(channelId, channel),
    ];
    if (issues.some((i) => i.severity === 'error')) {
      throw new FlowValidationError(issues, {
        internalStatus: 422,
        internalMessage: 'Cannot activate flow — fix the issues below first.',
      });
    }
  }

  return commitWrite(
    ctx,
    { flow: { ...flow, status: next }, nodes: null },
    async () => {
      let query = ctx.db
        .from('flows')
        .update({ status: next, updated_at: new Date().toISOString() })
        .eq('id', input.id)
        .eq('account_id', ctx.accountId);
      if (next === 'active') {
        query = query
          .eq('status', flow.status)
          .eq('updated_at', flow.updated_at);
      }
      const { data: updated, error } = await query.select().maybeSingle();
      if (error) throw internalError('flow status update', error);
      if (!updated) {
        throw next === 'active'
          ? await flowChangedError(ctx, input.id)
          : notFound('Flow');
      }

      // SPEC 075 F4 — o catálogo só tem activated/deactivated; rascunho e
      // arquivo são "não está rodando".
      await recordActivity(ctx.db, {
        accountId: ctx.accountId,
        resourceType: 'flow',
        action: next === 'active' ? 'flow.activated' : 'flow.deactivated',
        resourceId: input.id,
        resourceLabel: (updated as FlowRow).name ?? null,
        actor: toActivityActor(ctx.actor),
        metadata: { status: next },
      });
      return updated as FlowRow;
    }
  );
}

// ------------------------------------------------------------
// Excluir
// ------------------------------------------------------------

/**
 * Apaga o fluxo. CASCADE leva nós, execuções e eventos; execuções em curso
 * terminam na hora (o índice parcial libera o contato para novo gatilho).
 */
export async function deleteFlow(
  ctx: ServiceCtx,
  id: string
): Promise<{ id: string; name: string }> {
  const flow = await requireFlowRef(ctx, id);
  const { error } = await ctx.db
    .from('flows')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId);
  if (error) throw internalError('flow delete', error);
  await recordApiFlowActivity(ctx, 'flow.deleted', flow);
  return { id: flow.id, name: flow.name };
}
