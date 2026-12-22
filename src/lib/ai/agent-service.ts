// ============================================================
// Serviço do agente de IA (SPEC 090 F3, §4.2; inventário §1.3).
//
// Configuração do agente, histórico de prompt, teste (playground) e as
// ferramentas do agente, no padrão `(ctx: ServiceCtx, input)` de
// `src/lib/service/types.ts`. Hoje só a `/api/v1` chama; as rotas
// internas de `/api/ai/**` continuam como estão (a SPEC 092 mexe nelas).
//
// Regras deste módulo
//   * Nunca devolve chave (M-7): `api_key` e `embeddings_api_key` viram
//     só `has_key` / `has_embeddings_key`, e nenhum objeto deste módulo
//     carrega o texto cifrado para fora de `toAgentSettings`.
//   * Não troca provedor (M-8), não liga o interruptor geral `is_active`
//     (M-9) e não cria a configuração: sem `ai_configs` → 409
//     `not_configured` (P-19).
//   * `ctx.db` é service_role na v1: todo acesso filtra `account_id`.
//   * Sem `dry_run` (P-14): a rota recusa `?dry_run=true`.
//   * Atividade (`ai.*`) com o ator do contexto; texto livre (prompt,
//     mensagens) nunca vai para `metadata` nem para o rótulo.
// ============================================================

import { recordActivity } from '@/lib/activity/record';
import { isUuid } from '@/lib/api/uuid';
import { toActivityActor } from '@/lib/service/context';
import {
  badRequestError,
  internalError,
  invalidState,
  notConfigured,
  notFound,
  validationError,
} from '@/lib/service/errors';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

import { composeAgentTurn } from './compose';
import { loadAiConfig } from './config';
import { WRITE_CALLS_PER_CONVERSATION } from './defaults';
import { generateReply } from './generate';
import {
  PROMPT_VERSIONS_LIMIT,
  promptChanged,
  recordPromptVersion,
  type PromptVersion,
} from './prompt-versions';
import { getOpenRouterModels } from './openrouter-models';
import { parseProviderOptions } from './provider-options';
import { turnSources } from './sources';
import { toolRefsOutsideAccount } from './tools/account-refs';
import { parseToolsConfig, serializeToolsConfig } from './tools/config';
import { listCustomTools } from './tools/custom-tools';
import { displayOrigin } from './tools/http';
import { isWriteSwitchedOff } from './tools/kill-switch';
import { allTools } from './tools/registry';
import {
  TOOL_KEYS,
  type ToolKey,
  type ToolSetting,
  type ToolsConfig,
} from './tools/types';
import { AiError, type ChatMessage } from './types';
import { validateAiCredentials } from './validate';
import { decrypt } from '@/lib/whatsapp/encryption';

// ------------------------------------------------------------
// Erros comuns
// ------------------------------------------------------------

const NOT_CONFIGURED_MESSAGE =
  'The AI agent is not configured for this account. Set up the provider and key in the dashboard first.';

const KEY_UNREADABLE_MESSAGE =
  'The stored provider key could not be read. Re-enter it in the dashboard.';

/** 400 `invalid_reference` — id that is not a row of this account. */
export function invalidReference(
  message: string,
  details?: Record<string, unknown>
): ServiceError {
  return new ServiceError('invalid_reference', message, 400, details);
}

/**
 * The provider failed. The message is generic on purpose: the raw provider
 * error can carry identifiers (OpenRouter puts a `user_id` in its body);
 * `details.reason` keeps the stable `AiError` code.
 */
export function providerError(err: AiError): ServiceError {
  return new ServiceError(
    'provider_error',
    `The AI provider call failed (${err.code}).`,
    502,
    { reason: err.code }
  );
}

function providerLabel(provider: string): string {
  return provider === 'openai'
    ? 'OpenAI'
    : provider === 'anthropic'
      ? 'Anthropic'
      : provider === 'openrouter'
        ? 'OpenRouter'
        : provider;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Erro de consulta do supabase-js (PostgrestError), não de `decrypt`. */
function isDbError(err: unknown): boolean {
  return (
    !!err &&
    typeof err === 'object' &&
    !(err instanceof Error) &&
    'code' in err &&
    'details' in err
  );
}

// ------------------------------------------------------------
// Configuração do agente
// ------------------------------------------------------------

/** Colunas de `ai_configs` que este módulo lê. As duas cifradas só para
 *  virar booleano em `toAgentSettings`. */
const CONFIG_COLUMNS =
  'id, provider, model, system_prompt, is_active, auto_reply_enabled, ' +
  'auto_reply_max_per_conversation, handoff_agent_id, embeddings_provider, ' +
  'provider_options, updated_at, api_key, embeddings_api_key';

interface ConfigRow {
  id: string;
  provider: string;
  model: string;
  system_prompt: string | null;
  is_active: boolean;
  auto_reply_enabled: boolean;
  auto_reply_max_per_conversation: number;
  handoff_agent_id: string | null;
  embeddings_provider: string | null;
  provider_options: unknown;
  updated_at: string | null;
  api_key: string | null;
  embeddings_api_key: string | null;
}

/** O que a API mostra do agente. Sem chave: só a presença dela. */
export interface AgentSettings {
  provider: string;
  model: string;
  system_prompt: string | null;
  /** Interruptor geral: só leitura pela API (M-9). */
  is_active: boolean;
  auto_reply_enabled: boolean;
  auto_reply_max_per_conversation: number;
  handoff_agent_id: string | null;
  embeddings_provider: string;
  deny_data_collection: boolean;
  has_key: boolean;
  has_embeddings_key: boolean;
  updated_at: string | null;
}

/** Mapeamento explícito, campo a campo: o texto cifrado não passa. */
function toAgentSettings(row: ConfigRow): AgentSettings {
  return {
    provider: row.provider,
    model: row.model,
    system_prompt: row.system_prompt,
    is_active: row.is_active === true,
    auto_reply_enabled: row.auto_reply_enabled === true,
    auto_reply_max_per_conversation: row.auto_reply_max_per_conversation,
    handoff_agent_id: row.handoff_agent_id,
    embeddings_provider: row.embeddings_provider ?? 'openai',
    deny_data_collection: parseProviderOptions(row.provider_options)
      .denyDataCollection,
    has_key: !!row.api_key,
    has_embeddings_key: !!row.embeddings_api_key,
    updated_at: row.updated_at,
  };
}

async function loadConfigRow(ctx: ServiceCtx): Promise<ConfigRow> {
  const { data, error } = await ctx.db
    .from('ai_configs')
    .select(CONFIG_COLUMNS)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) throw internalError('ai config load failed', error);
  if (!data) throw notConfigured(NOT_CONFIGURED_MESSAGE);
  return data as unknown as ConfigRow;
}

export async function getAgentSettings(
  ctx: ServiceCtx
): Promise<AgentSettings> {
  return toAgentSettings(await loadConfigRow(ctx));
}

/** Teto do prompt aceito pela API (o painel não tem; 20 mil caracteres
 *  cobrem com folga qualquer prompt real e barram um corpo descontrolado). */
export const AGENT_PROMPT_MAX_CHARS = 20_000;
export const AGENT_MODEL_MAX_CHARS = 200;
/** Mesmos limites que o painel aplica (`/api/ai/config`). */
export const AUTO_REPLY_MAX_MIN = 1;
export const AUTO_REPLY_MAX_MAX = 20;

export interface AgentSettingsPatch {
  system_prompt?: string | null;
  model?: string;
  auto_reply_enabled?: boolean;
  auto_reply_max_per_conversation?: number;
  handoff_agent_id?: string | null;
}

const PATCH_KEYS = [
  'system_prompt',
  'model',
  'auto_reply_enabled',
  'auto_reply_max_per_conversation',
  'handoff_agent_id',
] as const;

/** Campos que existem no painel e a API recusa com uma dica. */
const REFUSED_KEYS: Record<string, string> = {
  api_key:
    "'api_key' is not accepted: provider keys are only set in the dashboard",
  embeddings_api_key:
    "'embeddings_api_key' is not accepted: provider keys are only set in the dashboard",
  provider:
    "'provider' is not accepted: switching the AI provider is only done in the dashboard",
  embeddings_provider:
    "'embeddings_provider' is not accepted: it is only changed in the dashboard",
  is_active:
    "'is_active' is not accepted: the AI master switch is only turned on or off in the dashboard",
};

/** Corpo do `PATCH /agent`: fechado, tipado, sem chave nem provedor. */
export function parseAgentSettingsPatch(body: unknown): AgentSettingsPatch {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (REFUSED_KEYS[key]) throw badRequestError(REFUSED_KEYS[key]);
    if (!(PATCH_KEYS as readonly string[]).includes(key)) {
      throw badRequestError(`'${key}' is not a known field`);
    }
  }
  const patch: AgentSettingsPatch = {};

  if ('system_prompt' in body) {
    const v = body.system_prompt;
    if (v !== null && typeof v !== 'string') {
      throw badRequestError("'system_prompt' must be a string or null");
    }
    const trimmed = typeof v === 'string' ? v.trim() : '';
    if (trimmed.length > AGENT_PROMPT_MAX_CHARS) {
      throw badRequestError(
        `'system_prompt' is too long (at most ${AGENT_PROMPT_MAX_CHARS} characters)`
      );
    }
    patch.system_prompt = trimmed || null;
  }

  if ('model' in body) {
    const v = body.model;
    const model = typeof v === 'string' ? v.trim() : '';
    if (!model) throw badRequestError("'model' must be a non-empty string");
    if (model.length > AGENT_MODEL_MAX_CHARS) {
      throw badRequestError(
        `'model' is too long (at most ${AGENT_MODEL_MAX_CHARS} characters)`
      );
    }
    patch.model = model;
  }

  if ('auto_reply_enabled' in body) {
    if (typeof body.auto_reply_enabled !== 'boolean') {
      throw badRequestError("'auto_reply_enabled' must be a boolean");
    }
    patch.auto_reply_enabled = body.auto_reply_enabled;
  }

  if ('auto_reply_max_per_conversation' in body) {
    const v = body.auto_reply_max_per_conversation;
    if (
      !Number.isInteger(v) ||
      (v as number) < AUTO_REPLY_MAX_MIN ||
      (v as number) > AUTO_REPLY_MAX_MAX
    ) {
      throw badRequestError(
        `'auto_reply_max_per_conversation' must be an integer from ${AUTO_REPLY_MAX_MIN} to ${AUTO_REPLY_MAX_MAX}`
      );
    }
    patch.auto_reply_max_per_conversation = v as number;
  }

  if ('handoff_agent_id' in body) {
    const v = body.handoff_agent_id;
    if (v === null || v === '') {
      patch.handoff_agent_id = null;
    } else if (typeof v === 'string' && isUuid(v.trim())) {
      patch.handoff_agent_id = v.trim().toLowerCase();
    } else {
      throw badRequestError(
        "'handoff_agent_id' must be a member's user id or null"
      );
    }
  }

  if (Object.keys(patch).length === 0) {
    throw badRequestError(
      `Nothing to update: send at least one of ${PATCH_KEYS.join(', ')}`
    );
  }
  return patch;
}

/** 422 `validation_failed` apontando `model` (SPEC 090 Q-15). */
function unknownModel(provider: string, model: string): ServiceError {
  return validationError([
    {
      path: 'model',
      message: `Model "${model}" is not available on ${provider}`,
    },
  ]);
}

/**
 * OpenRouter: `model` contra o catálogo público em cache (o mesmo que a
 * tela de configuração sugere), ANTES de gastar a chave. Aceita a variante
 * de roteamento de um modelo do catálogo (`…:nitro`, `…:floor`), que o
 * catálogo não lista. Catálogo indisponível (sem cópia, nem velha) → aceita
 * sem conferir: o catálogo é sugestão no painel (SPEC 089 D-2) e a API não
 * pode recusar uma troca legítima porque um terceiro piscou; o erro de
 * modelo, se houver, aparece no primeiro uso, como no painel.
 *
 * O cache dura 1 h: antes de recusar, relê o catálogo se a cópia tiver
 * mais de `CATALOG_RECHECK_MS`, para um modelo recém-lançado não ser
 * recusado. Custo limitado pelo orçamento de configuração (20/min).
 */
const CATALOG_RECHECK_MS = 5 * 60 * 1000;

async function assertOpenRouterModel(model: string): Promise<void> {
  const base = model.includes(':') ? model.slice(0, model.indexOf(':')) : null;
  const listed = (models: { id: string }[]) =>
    models.some((m) => m.id === model || (base !== null && m.id === base));
  try {
    if (listed(await getOpenRouterModels())) return;
    if (listed(await getOpenRouterModels(Date.now(), CATALOG_RECHECK_MS))) {
      return;
    }
  } catch (err) {
    console.warn('[agent PATCH] model catalog unavailable, not checked:', err);
    return;
  }
  throw unknownModel('OpenRouter', model);
}

/**
 * `PATCH /agent`. Só os campos enviados mudam. `model` diferente do atual
 * é conferido antes de gravar: no OpenRouter, contra o catálogo; em todos,
 * com o provedor usando a chave guardada, como o painel. Modelo que o
 * provedor não tem é `422 validation_failed` em `model`; `502
 * provider_error` fica para falha real do provedor (Q-15). O prompt
 * alterado grava uma versão (`source` = 'api' pela chave).
 */
export async function updateAgentSettings(
  ctx: ServiceCtx,
  patch: AgentSettingsPatch
): Promise<AgentSettings> {
  const current = await loadConfigRow(ctx);

  if (patch.handoff_agent_id) {
    const { data: member, error } = await ctx.db
      .from('profiles')
      .select('user_id')
      .eq('account_id', ctx.accountId)
      .eq('user_id', patch.handoff_agent_id)
      .maybeSingle();
    if (error) throw internalError('handoff member lookup failed', error);
    if (!member) {
      throw invalidReference(
        "'handoff_agent_id' is not a member of this account",
        { field: 'handoff_agent_id' }
      );
    }
  }

  if (patch.model !== undefined && patch.model !== current.model) {
    if (!current.api_key) throw notConfigured(NOT_CONFIGURED_MESSAGE);
    if (current.provider === 'openrouter') {
      await assertOpenRouterModel(patch.model);
    }
    let apiKey: string;
    try {
      apiKey = decrypt(current.api_key);
    } catch {
      throw notConfigured(KEY_UNREADABLE_MESSAGE);
    }
    try {
      await validateAiCredentials({
        provider: current.provider as Parameters<
          typeof validateAiCredentials
        >[0]['provider'],
        model: patch.model,
        apiKey,
      });
    } catch (err) {
      // OpenAI e Anthropic respondem 404 a um modelo que não existe (ou a
      // que a chave não tem acesso). O OpenRouter não chega aqui com isso:
      // o teste dele só confere a chave, e o catálogo já barrou o modelo.
      if (err instanceof AiError && err.upstreamStatus === 404) {
        throw unknownModel(providerLabel(current.provider), patch.model);
      }
      if (err instanceof AiError) throw providerError(err);
      throw internalError('model validation failed', err);
    }
  }

  const update: Record<string, unknown> = {};
  const changed: string[] = [];
  for (const key of PATCH_KEYS) {
    if (!(key in patch)) continue;
    const next = patch[key];
    const prev = current[key];
    const same =
      key === 'system_prompt'
        ? !promptChanged(prev as string | null, next as string | null)
        : prev === next;
    if (same) continue;
    update[key] = next;
    changed.push(key);
  }

  if (changed.length === 0) return toAgentSettings(current);

  const { data, error } = await ctx.db
    .from('ai_configs')
    .update(update)
    .eq('account_id', ctx.accountId)
    .select(CONFIG_COLUMNS);
  if (error) throw internalError('ai config update failed', error);
  const row = ((data ?? []) as unknown as ConfigRow[])[0];
  // Apagada entre a leitura e a escrita.
  if (!row) throw notConfigured(NOT_CONFIGURED_MESSAGE);

  if (changed.includes('system_prompt')) {
    await recordPromptVersion(ctx.db, {
      accountId: ctx.accountId,
      systemPrompt: row.system_prompt,
      source: ctx.actor.kind === 'api' ? 'api' : 'panel',
      createdBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
    });
  }

  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    action: 'ai.config_updated',
    resourceType: 'ai',
    resourceId: row.id,
    actor: toActivityActor(ctx.actor),
    metadata: {
      fields: changed,
      ...('auto_reply_enabled' in update
        ? { auto_reply_enabled: update.auto_reply_enabled }
        : {}),
    },
  });

  return toAgentSettings(row);
}

// ------------------------------------------------------------
// Versões do prompt
// ------------------------------------------------------------

export async function listPromptVersions(
  ctx: ServiceCtx
): Promise<PromptVersion[]> {
  const { data, error } = await ctx.db
    .from('ai_prompt_versions')
    .select('id, system_prompt, note, source, created_by, created_at')
    .eq('account_id', ctx.accountId)
    .order('created_at', { ascending: false })
    .limit(PROMPT_VERSIONS_LIMIT);
  if (error) throw internalError('prompt versions load failed', error);
  return (data ?? []) as PromptVersion[];
}

/**
 * Volta o prompt a uma versão. O histórico só cresce: a restauração vira
 * uma versão nova com `note = restore:<id>`. Mesmo texto do atual = nada
 * gravado, `changed: false`.
 */
export async function restorePromptVersion(
  ctx: ServiceCtx,
  input: { id: string }
): Promise<{ changed: boolean; agent: AgentSettings }> {
  if (!isUuid(input.id)) throw notFound('Prompt version');
  const { data: version, error: vErr } = await ctx.db
    .from('ai_prompt_versions')
    .select('id, system_prompt')
    .eq('id', input.id)
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (vErr) throw internalError('prompt version load failed', vErr);
  if (!version) throw notFound('Prompt version');

  const current = await loadConfigRow(ctx);
  const restored =
    String((version as { system_prompt: string }).system_prompt ?? '').trim() ||
    null;
  if (!promptChanged(current.system_prompt, restored)) {
    return { changed: false, agent: toAgentSettings(current) };
  }

  const { data, error } = await ctx.db
    .from('ai_configs')
    .update({ system_prompt: restored })
    .eq('account_id', ctx.accountId)
    .select(CONFIG_COLUMNS);
  if (error) throw internalError('prompt restore failed', error);
  const row = ((data ?? []) as unknown as ConfigRow[])[0];
  if (!row) throw notConfigured(NOT_CONFIGURED_MESSAGE);

  await recordPromptVersion(ctx.db, {
    accountId: ctx.accountId,
    systemPrompt: restored,
    note: `restore:${input.id}`,
    source: ctx.actor.kind === 'api' ? 'api' : 'panel',
    createdBy: ctx.actor.kind === 'user' ? ctx.actor.userId : null,
  });
  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    action: 'ai.prompt_restored',
    resourceType: 'ai',
    resourceId: row.id,
    actor: toActivityActor(ctx.actor),
    metadata: { version_id: input.id },
  });
  return { changed: true, agent: toAgentSettings(row) };
}

// ------------------------------------------------------------
// Teste do agente (playground)
// ------------------------------------------------------------

/** Turnos levados ao modelo, como o playground do painel. */
export const AGENT_TEST_MAX_TURNS = 20;
/** Mensagens aceitas no corpo (as mais antigas além de 20 são cortadas). */
export const AGENT_TEST_MAX_MESSAGES = 50;
export const AGENT_TEST_MESSAGE_MAX_CHARS = 4000;

export function parseAgentTestBody(body: unknown): ChatMessage[] {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (key !== 'messages') {
      throw badRequestError(`'${key}' is not a known field`);
    }
  }
  const raw = body.messages;
  if (!Array.isArray(raw) || raw.length === 0) {
    throw badRequestError("'messages' must be a non-empty array");
  }
  if (raw.length > AGENT_TEST_MAX_MESSAGES) {
    throw badRequestError(
      `'messages' has more than ${AGENT_TEST_MAX_MESSAGES} items`
    );
  }
  const messages = raw.map((m, i): ChatMessage => {
    const at = `messages[${i}]`;
    if (!isPlainObject(m)) throw badRequestError(`'${at}' must be an object`);
    for (const key of Object.keys(m)) {
      if (key !== 'role' && key !== 'content') {
        throw badRequestError(`'${at}.${key}' is not a known field`);
      }
    }
    if (m.role !== 'user' && m.role !== 'assistant') {
      throw badRequestError(`'${at}.role' must be "user" or "assistant"`);
    }
    if (typeof m.content !== 'string' || !m.content.trim()) {
      throw badRequestError(`'${at}.content' must be a non-empty string`);
    }
    if (m.content.length > AGENT_TEST_MESSAGE_MAX_CHARS) {
      throw badRequestError(
        `'${at}.content' is too long (at most ${AGENT_TEST_MESSAGE_MAX_CHARS} characters)`
      );
    }
    return { role: m.role, content: m.content };
  });
  if (messages[messages.length - 1].role !== 'user') {
    throw badRequestError("The last item of 'messages' must be from the user");
  }
  return messages.slice(-AGENT_TEST_MAX_TURNS);
}

export interface AgentTestResult {
  reply: string;
  handoff: boolean;
  sources: {
    chunk_id: string;
    document_id: string | null;
    title: string | null;
    score: number;
  }[];
  tool_calls: {
    step: number;
    name: string;
    arguments: unknown;
    status: 'ok' | 'error' | 'simulated';
    error?: string;
    risk?: 'read' | 'write';
  }[];
  steps: number;
  handoff_request?: { reason: string; summary: string };
  tools_disabled?: 'unsupported';
  stop_reason?: 'step_limit';
}

/**
 * Uma rodada do agente, sem WhatsApp e sem gravar nada: o mesmo caminho do
 * playground do painel (`mode: 'playground'`) — base de conhecimento,
 * exemplos aprovados e ferramentas ligadas, com as de escrita SEMPRE em
 * simulação (D-18). Lê a configuração mesmo com o interruptor geral
 * desligado, para testar antes de ligar. Gasta tokens da chave da conta.
 */
export async function testAgent(
  ctx: ServiceCtx,
  input: { messages: ChatMessage[] }
): Promise<AgentTestResult> {
  let config;
  try {
    config = await loadAiConfig(ctx.db, ctx.accountId, {
      requireActive: false,
    });
  } catch (err) {
    // A leitura falhou (`AiError` `database_error` do `loadAiConfig`, ou erro
    // cru do PostgREST: tem `code` e `details`) → 500; senão foi o `decrypt`
    // da chave → 409. A mensagem do erro não sai.
    if (
      (err instanceof AiError && err.code === 'database_error') ||
      isDbError(err)
    ) {
      throw internalError('ai config load failed', err);
    }
    console.error(
      '[ai agent-service] test config key unreadable:',
      (err as Error)?.name
    );
    throw notConfigured(KEY_UNREADABLE_MESSAGE);
  }
  if (!config) throw notConfigured(NOT_CONFIGURED_MESSAGE);

  try {
    const turn = await composeAgentTurn({
      db: ctx.db,
      accountId: ctx.accountId,
      config,
      mode: 'playground',
      messages: input.messages,
    });
    const result = await generateReply({
      config,
      systemPrompt: turn.systemPrompt,
      messages: turn.messages,
      tools: turn.tools,
      toolContext: turn.toolContext,
      fallbackSystemPrompt: turn.fallbackSystemPrompt,
    });
    const out: AgentTestResult = {
      reply: result.text,
      handoff: result.handoff,
      sources: turnSources(turn.sources, result.toolSources).map((s) => ({
        chunk_id: s.chunkId,
        document_id: s.documentId,
        title: s.title,
        score: s.score,
      })),
      tool_calls: (result.toolCalls ?? []).map((c) => ({
        step: c.step,
        name: c.name,
        arguments: c.arguments,
        status: c.status,
        ...(c.error ? { error: c.error } : {}),
        ...(c.risk ? { risk: c.risk } : {}),
      })),
      steps: result.steps ?? 1,
    };
    if (result.handoffRequest) out.handoff_request = result.handoffRequest;
    if (result.toolsDisabled) out.tools_disabled = result.toolsDisabled;
    if (result.stopReason === 'step_limit') out.stop_reason = 'step_limit';
    return out;
  } catch (err) {
    if (err instanceof AiError) throw providerError(err);
    throw internalError('agent test failed', err);
  }
}

// ------------------------------------------------------------
// Ferramentas do agente
// ------------------------------------------------------------

const SETTING_FIELDS = {
  visible_fields: 'visibleFields',
  pipeline_ids: 'pipelineIds',
  stage_ids: 'stageIds',
  tag_ids: 'tagIds',
  writable_fields: 'writableFields',
} as const satisfies Record<string, keyof ToolSetting>;

type SettingField = keyof typeof SETTING_FIELDS;

/** Uma ferramenta do catálogo, com o que a conta ligou. */
export interface AgentToolView {
  key: ToolKey;
  risk: 'read' | 'write';
  enabled: boolean;
  /** Escrita desligada no servidor (`AI_TOOL_WRITES=off`): ligada aqui,
   *  ainda não roda. */
  switched_off: boolean;
  visible_fields?: string[];
  pipeline_ids?: string[];
  stage_ids?: string[];
  tag_ids?: string[];
  writable_fields?: string[];
}

/** A ferramenta HTTP da conta: só leitura pela API, sem segredo. */
export interface AgentHttpToolView {
  id: string;
  name: string;
  description: string;
  method: 'GET' | 'POST';
  risk: 'read' | 'write';
  /** Só a origem (`https://host/…`): caminho e query podem carregar um
   *  token (URL de webhook), então ficam no painel, como para o modelo. */
  url: string;
  input_schema: unknown;
  /** Só se há cabeçalhos; nomes e valores ficam no painel. */
  has_headers: boolean;
  timeout_ms: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AgentTools {
  tools: AgentToolView[];
  http_tools: AgentHttpToolView[];
  write_calls_per_conversation: number;
}

function toolView(
  key: ToolKey,
  risk: 'read' | 'write',
  s?: ToolSetting
): AgentToolView {
  const view: AgentToolView = {
    key,
    risk,
    enabled: s?.enabled === true,
    switched_off: risk === 'write' && isWriteSwitchedOff(key),
  };
  if (s) {
    for (const [field, prop] of Object.entries(SETTING_FIELDS) as [
      SettingField,
      keyof ToolSetting,
    ][]) {
      const list = s[prop];
      if (Array.isArray(list)) view[field] = [...list];
    }
  }
  return view;
}

interface LoadedToolsConfig {
  id: string;
  config: ToolsConfig;
  /** Precondição da escrita (Q-16), como veio do PostgREST. */
  updatedAt: string | null;
}

async function loadToolsConfig(ctx: ServiceCtx): Promise<LoadedToolsConfig> {
  const { data, error } = await ctx.db
    .from('ai_configs')
    .select('id, tools_config, updated_at')
    .eq('account_id', ctx.accountId)
    .maybeSingle();
  if (error) throw internalError('tools config load failed', error);
  if (!data) throw notConfigured(NOT_CONFIGURED_MESSAGE);
  const row = data as {
    id: string;
    tools_config?: unknown;
    updated_at?: string | null;
  };
  return {
    id: row.id,
    config: parseToolsConfig(row.tools_config),
    updatedAt: row.updated_at ?? null,
  };
}

async function httpToolViews(ctx: ServiceCtx): Promise<AgentHttpToolView[]> {
  const res = await listCustomTools(ctx.db, ctx.accountId);
  if (!res.ok) throw internalError(`http tools load failed (${res.code})`);
  return res.value.map((t) => ({
    id: t.id,
    name: t.name,
    description: t.description,
    method: t.method,
    risk: t.risk,
    url: displayOrigin(t.url),
    input_schema: t.input_schema,
    has_headers: t.has_headers,
    timeout_ms: t.timeout_ms,
    is_active: t.is_active,
    created_at: t.created_at,
    updated_at: t.updated_at,
  }));
}

function toolsOf(config: ToolsConfig): AgentToolView[] {
  return allTools().map((t) =>
    toolView(t.key as ToolKey, t.risk, config[t.key as ToolKey])
  );
}

export async function getAgentTools(ctx: ServiceCtx): Promise<AgentTools> {
  const { config } = await loadToolsConfig(ctx);
  return {
    tools: toolsOf(config),
    http_tools: await httpToolViews(ctx),
    write_calls_per_conversation: WRITE_CALLS_PER_CONVERSATION,
  };
}

/** Patch por ferramenta: só os campos enviados mudam. */
export type AgentToolsPatch = Partial<
  Record<
    ToolKey,
    { enabled?: boolean } & Partial<Record<SettingField, string[]>>
  >
>;

const MAX_LIST = 200;

/**
 * Corpo do `PATCH /agent/tools`: `{ tools: { <chave>: { enabled?, listas? } } }`.
 * Chave fora do catálogo (inclusive o nome de uma ferramenta HTTP, que só
 * o painel liga) → 400 `unknown_tool`. Entrada de lista que o motor
 * descartaria (campo inexistente, id mal formado) → 400, em vez de sumir
 * em silêncio e deixar o cliente achar que liberou.
 */
export function parseAgentToolsPatch(body: unknown): AgentToolsPatch {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (key !== 'tools') throw badRequestError(`'${key}' is not a known field`);
  }
  const raw = body.tools;
  if (!isPlainObject(raw) || Object.keys(raw).length === 0) {
    throw badRequestError("'tools' must be a non-empty object keyed by tool");
  }
  const unknown = Object.keys(raw).filter(
    (k) => !(TOOL_KEYS as readonly string[]).includes(k)
  );
  if (unknown.length > 0) {
    throw new ServiceError(
      'unknown_tool',
      `Unknown tool: ${unknown.join(', ')}. HTTP tools are managed in the dashboard.`,
      400,
      { tools: unknown }
    );
  }

  const patch: AgentToolsPatch = {};
  for (const [key, value] of Object.entries(raw) as [ToolKey, unknown][]) {
    const at = `tools.${key}`;
    if (!isPlainObject(value))
      throw badRequestError(`'${at}' must be an object`);
    const entry: { enabled?: boolean } & Partial<
      Record<SettingField, string[]>
    > = {};
    for (const [field, v] of Object.entries(value)) {
      if (field === 'enabled') {
        if (typeof v !== 'boolean') {
          throw badRequestError(`'${at}.enabled' must be a boolean`);
        }
        entry.enabled = v;
        continue;
      }
      if (!(field in SETTING_FIELDS)) {
        throw badRequestError(`'${at}.${field}' is not a known field`);
      }
      if (!Array.isArray(v) || v.some((x) => typeof x !== 'string')) {
        throw badRequestError(`'${at}.${field}' must be an array of strings`);
      }
      if (v.length > MAX_LIST) {
        throw badRequestError(
          `'${at}.${field}' has more than ${MAX_LIST} items`
        );
      }
      const wanted = [
        ...new Set(
          (v as string[]).map((x) => x.trim().toLowerCase()).filter(Boolean)
        ),
      ];
      const prop = SETTING_FIELDS[field as SettingField];
      const kept =
        parseToolsConfig({ [key]: { [field]: wanted } })[key]?.[prop] ?? [];
      const rejected = wanted.filter((x) => !(kept as string[]).includes(x));
      if (rejected.length > 0) {
        throw new ServiceError(
          'bad_request',
          `'${at}.${field}' has invalid entries: ${rejected.slice(0, 5).join(', ')}`,
          400,
          { path: `${at}.${field}`, invalid: rejected.slice(0, 20) }
        );
      }
      entry[field as SettingField] = kept as string[];
    }
    if (Object.keys(entry).length === 0) {
      throw badRequestError(`'${at}' has nothing to change`);
    }
    patch[key] = entry;
  }
  return patch;
}

/** Ferramentas de escrita que o patch LIGA (estavam desligadas). */
export function writeToolsTurnedOn(
  current: ToolsConfig,
  patch: AgentToolsPatch
): ToolKey[] {
  const risks = new Map(allTools().map((t) => [t.key, t.risk]));
  return (Object.keys(patch) as ToolKey[]).filter(
    (k) =>
      risks.get(k) === 'write' &&
      patch[k]?.enabled === true &&
      current[k]?.enabled !== true
  );
}

/** As listas que o patch envia, por ferramenta (para conferir a conta). */
function patchedLists(
  patch: AgentToolsPatch
): Record<ToolKey, Partial<ToolSetting>> {
  const out = {} as Record<ToolKey, Partial<ToolSetting>>;
  for (const [key, entry] of Object.entries(patch) as [
    ToolKey,
    NonNullable<AgentToolsPatch[ToolKey]>,
  ][]) {
    const lists: Partial<ToolSetting> = {};
    for (const [field, prop] of Object.entries(SETTING_FIELDS) as [
      SettingField,
      keyof ToolSetting,
    ][]) {
      if (entry[field] !== undefined) {
        (lists as Record<string, unknown>)[prop] = entry[field];
      }
    }
    out[key] = lists;
  }
  return out;
}

/** O `tools_config` depois do patch: só as ferramentas e campos enviados mudam. */
function mergeToolsPatch(
  current: ToolsConfig,
  patch: AgentToolsPatch
): ToolsConfig {
  const lists = patchedLists(patch);
  const next: ToolsConfig = { ...current };
  for (const [key, entry] of Object.entries(patch) as [
    ToolKey,
    NonNullable<AgentToolsPatch[ToolKey]>,
  ][]) {
    next[key] = {
      ...(current[key] ?? { enabled: false }),
      ...lists[key],
      ...(entry.enabled !== undefined ? { enabled: entry.enabled } : {}),
    };
  }
  return next;
}

/**
 * Grava `stored` só se a linha ainda é a que foi lida (Q-16): o gatilho da
 * 029 sobe `updated_at` em todo UPDATE de `ai_configs`. `false` = zero
 * linhas (outra escrita chegou antes, ou a configuração sumiu).
 */
async function writeToolsConfig(
  ctx: ServiceCtx,
  loaded: LoadedToolsConfig,
  stored: unknown
): Promise<boolean> {
  let q = ctx.db
    .from('ai_configs')
    .update({ tools_config: stored })
    .eq('account_id', ctx.accountId)
    .eq('id', loaded.id);
  // Linha sem `updated_at` (não deveria existir: a 029 tem default) segue
  // sem a precondição, como antes.
  if (loaded.updatedAt !== null) q = q.eq('updated_at', loaded.updatedAt);
  const { data, error } = await q.select('id');
  if (error) throw internalError('tools config update failed', error);
  return Array.isArray(data) && data.length === 1;
}

/**
 * `PATCH /agent/tools`: mescla por ferramenta (a rota interna troca o
 * `tools_config` inteiro). Ids das listas enviadas fora da conta → 400
 * `invalid_reference`. Ferramentas nascem desligadas: uma chave nova sem
 * `enabled` fica desligada.
 *
 * Q-16: ler, mesclar e gravar o objeto inteiro perdia um de dois `PATCH`
 * simultâneos (o segundo regravava a leitura de antes do primeiro). A
 * escrita exige o `updated_at` lido; sem linha, relê, mescla de novo sobre
 * o que o outro gravou e tenta UMA vez mais. Perdendo de novo, 409
 * `invalid_state` com `details.reason: "modified"`: o cliente repete.
 */
export async function updateAgentTools(
  ctx: ServiceCtx,
  patch: AgentToolsPatch
): Promise<AgentTools> {
  let loaded = await loadToolsConfig(ctx);

  // As listas vêm só do patch: conferidas uma vez, valem para a releitura.
  const patchOnly: ToolsConfig = {};
  for (const [key, lists] of Object.entries(patchedLists(patch)) as [
    ToolKey,
    Partial<ToolSetting>,
  ][]) {
    patchOnly[key] = { enabled: false, ...lists };
  }
  const outside = await toolRefsOutsideAccount(
    ctx.db,
    ctx.accountId,
    patchOnly
  );
  if (outside === null) throw internalError('tool references check failed');
  if (outside.length > 0) {
    throw invalidReference(
      'Some ids in the allow-lists do not exist in this account',
      { ids: outside.slice(0, 20) }
    );
  }

  let current = loaded.config;
  let next = mergeToolsPatch(current, patch);
  let stored = serializeToolsConfig(next);
  if (!(await writeToolsConfig(ctx, loaded, stored))) {
    // Sumiu → `not_configured` (loadToolsConfig); mudou → mescla de novo.
    loaded = await loadToolsConfig(ctx);
    current = loaded.config;
    next = mergeToolsPatch(current, patch);
    stored = serializeToolsConfig(next);
    if (!(await writeToolsConfig(ctx, loaded, stored))) {
      throw invalidState(
        'The tools configuration changed while this request ran; retry.',
        { reason: 'modified' }
      );
    }
  }
  const { id } = loaded;

  const keys = Object.keys(patch) as ToolKey[];
  await recordActivity(ctx.db, {
    accountId: ctx.accountId,
    action: 'ai.tools_updated',
    resourceType: 'ai',
    resourceId: id,
    actor: toActivityActor(ctx.actor),
    metadata: {
      tools: keys,
      enabled: keys.filter(
        (k) => next[k]?.enabled === true && current[k]?.enabled !== true
      ),
      disabled: keys.filter(
        (k) => next[k]?.enabled !== true && current[k]?.enabled === true
      ),
    },
  });

  const parsed = parseToolsConfig(stored);
  return {
    tools: toolsOf(parsed),
    http_tools: await httpToolViews(ctx),
    write_calls_per_conversation: WRITE_CALLS_PER_CONVERSATION,
  };
}
