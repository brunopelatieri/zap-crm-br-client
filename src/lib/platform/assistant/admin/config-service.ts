// ============================================================
// Configuração do assistente da plataforma, lado do console
// (SPEC 091 A-3, A-6, A-18, §5.3). Serviço único para `/admin/assistant` e
// (F4b) `PATCH /api/platform/v1/assistant`.
//
//   * O estado devolvido é MASCARADO: `hasKey`/`hasEmbeddingsKey`, nunca a
//     chave nem o texto cifrado. A chave só entra (`api_key`) e é gravada
//     cifrada com o mesmo AES-256-GCM das chaves de conta.
//   * Chave nova é validada no provedor ANTES de gravar (mesma disciplina
//     de `/api/ai/config`).
//   * Ligar sem provedor, modelo e chave = 409 `not_configured` (A-18).
//   * Toda mudança grava `platform_audit_log` com o ator; o `payload` só
//     leva NOMES de campo e indicadores (`keyChanged`), jamais o valor.
//   * Mensagens de erro em inglês, `code` estável (a tela traduz).
// ============================================================

import { embedTexts } from '@/lib/ai/embeddings';
import { generateReply } from '@/lib/ai/generate';
import {
  parseProviderOptions,
  serializeProviderOptions,
} from '@/lib/ai/provider-options';
import {
  AI_PROVIDERS,
  AiError,
  partialOf,
  type AiConfig,
  type AiProvider,
  type AiUsage,
  type EmbeddingsProvider,
} from '@/lib/ai/types';
import { validateAiCredentials } from '@/lib/ai/validate';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';
import { writePlatformAudit } from '@/lib/platform/audit';
import { decrypt, encrypt } from '@/lib/whatsapp/encryption';

import {
  getPlatformAssistantStatus,
  PLATFORM_ASSISTANT_CONFIG_TABLE,
  type PlatformAssistantStatus,
} from '../config';
import {
  parseAssistantFeatures,
  parseAssistantFeaturesPatch,
  type AssistantFeatures,
} from '../features';
import {
  DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET,
  PLATFORM_ASSISTANT_DEFAULT_MODEL,
  PLATFORM_ASSISTANT_DEFAULT_PROVIDER,
} from '../limits';
import { logAssistantUsage } from '../quota';
import { isPlainObject, type AssistantAdminCtx } from './context';

const EMBEDDINGS_PROVIDERS: readonly EmbeddingsProvider[] = [
  'openai',
  'openrouter',
];

const MODEL_MAX_CHARS = 200;
const KEY_MAX_CHARS = 512;
/** Teto sanitário do orçamento (10 bilhões de tokens por dia). */
const BUDGET_MAX = 10_000_000_000;

export interface AssistantAdminState extends PlatformAssistantStatus {
  /** Valores de pré-preenchimento do formulário (F0 ratificada). */
  defaults: { provider: AiProvider; model: string; dailyTokenBudget: number };
}

export interface AssistantConfigPatch {
  provider?: AiProvider;
  model?: string;
  /** Texto novo da chave do chat; ausente = mantém a gravada. */
  api_key?: string;
  embeddings_provider?: EmbeddingsProvider;
  /** String = grava/troca; `null` = apaga; ausente = mantém. */
  embeddings_api_key?: string | null;
  daily_token_budget?: number;
  deny_data_collection?: boolean;
  is_active?: boolean;
  /** Chaves de recurso (SPEC 093 E-19): só as enviadas mudam. */
  features?: Partial<AssistantFeatures>;
}

const PATCH_KEYS = [
  'provider',
  'model',
  'api_key',
  'embeddings_provider',
  'embeddings_api_key',
  'daily_token_budget',
  'deny_data_collection',
  'is_active',
  'features',
] as const;

/** Corpo do `PATCH`, fechado nos campos conhecidos. Devolve o erro em vez de lançar. */
export function parseAssistantConfigPatch(
  body: unknown
): ConsoleResult<AssistantConfigPatch> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (!(PATCH_KEYS as readonly string[]).includes(key)) {
      return fail(400, 'bad_request', `'${key}' is not a known field`);
    }
  }
  if (Object.keys(body).length === 0) {
    return fail(
      400,
      'bad_request',
      `Nothing to update: send at least one of ${PATCH_KEYS.join(', ')}`
    );
  }
  const patch: AssistantConfigPatch = {};

  if (body.provider !== undefined) {
    if (!AI_PROVIDERS.includes(body.provider as AiProvider)) {
      return fail(
        400,
        'invalid_provider',
        "'provider' must be one of: openai, anthropic, openrouter"
      );
    }
    patch.provider = body.provider as AiProvider;
  }
  if (body.model !== undefined) {
    const model = typeof body.model === 'string' ? body.model.trim() : '';
    if (!model || model.length > MODEL_MAX_CHARS) {
      return fail(
        400,
        'invalid_model',
        `'model' must be a non-empty string of at most ${MODEL_MAX_CHARS} characters`
      );
    }
    patch.model = model;
  }
  if (body.api_key !== undefined) {
    const key = typeof body.api_key === 'string' ? body.api_key.trim() : '';
    if (!key || key.length > KEY_MAX_CHARS) {
      return fail(
        400,
        'invalid_key',
        "'api_key' must be a non-empty string; omit it to keep the stored key"
      );
    }
    patch.api_key = key;
  }
  if (body.embeddings_provider !== undefined) {
    if (!EMBEDDINGS_PROVIDERS.includes(body.embeddings_provider as never)) {
      return fail(
        400,
        'invalid_embeddings_provider',
        "'embeddings_provider' must be 'openai' or 'openrouter'"
      );
    }
    patch.embeddings_provider = body.embeddings_provider as EmbeddingsProvider;
  }
  if (body.embeddings_api_key !== undefined) {
    if (body.embeddings_api_key === null) {
      patch.embeddings_api_key = null;
    } else {
      const key =
        typeof body.embeddings_api_key === 'string'
          ? body.embeddings_api_key.trim()
          : '';
      if (!key || key.length > KEY_MAX_CHARS) {
        return fail(
          400,
          'invalid_key',
          "'embeddings_api_key' must be a non-empty string or null (clear)"
        );
      }
      patch.embeddings_api_key = key;
    }
  }
  if (body.daily_token_budget !== undefined) {
    const n = body.daily_token_budget;
    if (
      typeof n !== 'number' ||
      !Number.isInteger(n) ||
      n <= 0 ||
      n > BUDGET_MAX
    ) {
      return fail(
        400,
        'invalid_budget',
        `'daily_token_budget' must be a positive integer up to ${BUDGET_MAX}`
      );
    }
    patch.daily_token_budget = n;
  }
  if (body.deny_data_collection !== undefined) {
    if (typeof body.deny_data_collection !== 'boolean') {
      return fail(
        400,
        'bad_request',
        "'deny_data_collection' must be a boolean"
      );
    }
    patch.deny_data_collection = body.deny_data_collection;
  }
  if (body.is_active !== undefined) {
    if (typeof body.is_active !== 'boolean') {
      return fail(400, 'bad_request', "'is_active' must be a boolean");
    }
    patch.is_active = body.is_active;
  }
  if (body.features !== undefined) {
    const parsed = parseAssistantFeaturesPatch(body.features);
    if (!parsed.ok) return fail(400, 'invalid_features', parsed.error);
    patch.features = parsed.value;
  }
  return { ok: true, data: patch };
}

/** Estado mascarado + padrões do formulário. Lança se o banco falhar. */
export async function getAssistantAdminState(
  ctx: AssistantAdminCtx
): Promise<AssistantAdminState> {
  const status = await getPlatformAssistantStatus(ctx.db);
  return {
    ...status,
    defaults: {
      provider: PLATFORM_ASSISTANT_DEFAULT_PROVIDER,
      model: PLATFORM_ASSISTANT_DEFAULT_MODEL,
      dailyTokenBudget: DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET,
    },
  };
}

interface StoredRow {
  provider: string | null;
  model: string | null;
  api_key: string | null;
  embeddings_provider: string | null;
  provider_options: unknown;
  features: unknown;
}

async function readStoredRow(
  ctx: AssistantAdminCtx
): Promise<StoredRow | null> {
  const { data, error } = await ctx.db
    .from(PLATFORM_ASSISTANT_CONFIG_TABLE)
    .select(
      'provider, model, api_key, embeddings_provider, provider_options, features'
    )
    .eq('id', true)
    .maybeSingle();
  if (error) throw error;
  return (data as StoredRow | null) ?? null;
}

function aiFailure(err: unknown, prefix = ''): ReturnType<typeof fail> {
  if (err instanceof AiError) {
    return fail(400, err.code, `${prefix}${err.message}`);
  }
  console.error('[platform assistant] provider check failed');
  return fail(
    400,
    'provider_check_failed',
    `${prefix}Could not validate the key with the provider.`
  );
}

/**
 * Grava a configuração. Devolve o estado mascarado novo e se a base deve
 * ser reindexada (provedor/chave de embeddings mudou: as fatias antigas
 * ficam só léxicas até reindexar).
 */
export async function updateAssistantConfig(
  ctx: AssistantAdminCtx,
  patch: AssistantConfigPatch
): Promise<
  ConsoleResult<{ state: AssistantAdminState; reindexRecommended: boolean }>
> {
  let existing: StoredRow | null;
  try {
    existing = await readStoredRow(ctx);
  } catch {
    return fail(500, 'internal_error', 'Failed to load the configuration');
  }

  const provider: AiProvider =
    patch.provider ??
    (AI_PROVIDERS.find((p) => p === existing?.provider) ||
      PLATFORM_ASSISTANT_DEFAULT_PROVIDER);
  const model =
    patch.model ??
    (existing?.model?.trim() || PLATFORM_ASSISTANT_DEFAULT_MODEL);

  // Chave efetiva do chat: a nova, ou a gravada (decifrada só para validar).
  let effectiveKey: string | null = patch.api_key ?? null;
  if (!effectiveKey && existing?.api_key) {
    try {
      effectiveKey = decrypt(existing.api_key);
    } catch {
      if (patch.is_active === true || patch.provider || patch.model) {
        return fail(
          400,
          'stored_key_unreadable',
          'The stored API key could not be decrypted: enter it again.'
        );
      }
    }
  }

  if (patch.is_active === true && !(effectiveKey && provider && model)) {
    return fail(
      409,
      'not_configured',
      'Set the provider, the model and the API key before turning the assistant on.'
    );
  }

  const credentialsChanged =
    patch.api_key !== undefined ||
    (effectiveKey !== null &&
      (provider !== existing?.provider || model !== (existing?.model ?? '')));
  if (credentialsChanged && effectiveKey) {
    try {
      await validateAiCredentials({ provider, model, apiKey: effectiveKey });
    } catch (err) {
      return aiFailure(err);
    }
  }

  if (typeof patch.embeddings_api_key === 'string') {
    try {
      await embedTexts(
        {
          provider:
            patch.embeddings_provider ??
            (EMBEDDINGS_PROVIDERS.find(
              (p) => p === existing?.embeddings_provider
            ) ||
              'openai'),
          apiKey: patch.embeddings_api_key,
        },
        ['ping']
      );
    } catch (err) {
      return aiFailure(err, 'Embeddings key: ');
    }
  }

  const update: Record<string, unknown> = {};
  const changed: string[] = [];
  const set = (column: string, value: unknown, label = column) => {
    update[column] = value;
    changed.push(label);
  };
  if (patch.provider !== undefined) set('provider', patch.provider);
  if (patch.model !== undefined) set('model', patch.model);
  if (patch.api_key !== undefined) set('api_key', encrypt(patch.api_key));
  if (patch.embeddings_provider !== undefined) {
    set('embeddings_provider', patch.embeddings_provider);
  }
  if (patch.embeddings_api_key !== undefined) {
    set(
      'embeddings_api_key',
      patch.embeddings_api_key === null
        ? null
        : encrypt(patch.embeddings_api_key)
    );
  }
  if (patch.daily_token_budget !== undefined) {
    set('daily_token_budget', patch.daily_token_budget);
  }
  if (patch.deny_data_collection !== undefined) {
    set(
      'provider_options',
      serializeProviderOptions({
        ...parseProviderOptions(existing?.provider_options),
        denyDataCollection: patch.deny_data_collection,
      }),
      'deny_data_collection'
    );
    // `serializeProviderOptions` devolve `{}` com a opção desligada; a coluna
    // aceita (objeto), e `parseProviderOptions` lê `{}` como "desligado".
  }
  if (patch.is_active !== undefined) set('is_active', patch.is_active);
  if (patch.features !== undefined) {
    set('features', {
      ...parseAssistantFeatures(existing?.features),
      ...patch.features,
    });
  }

  const { error } = await ctx.db
    .from(PLATFORM_ASSISTANT_CONFIG_TABLE)
    .upsert(
      { id: true, ...update, updated_by: ctx.actor },
      { onConflict: 'id' }
    );
  if (error) {
    console.error(
      '[platform assistant] config save failed (code',
      error.code ?? 'unknown',
      ')'
    );
    return fail(500, 'internal_error', 'Failed to save the configuration');
  }

  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.config.update',
    payload: {
      changedKeys: changed,
      keyChanged: patch.api_key !== undefined,
      embeddingsKeyChanged: patch.embeddings_api_key !== undefined,
      ...(patch.is_active !== undefined ? { isActive: patch.is_active } : {}),
      ...(patch.features !== undefined ? { features: patch.features } : {}),
    },
  });

  return {
    ok: true,
    data: {
      state: await getAssistantAdminState(ctx),
      reindexRecommended:
        patch.embeddings_provider !== undefined ||
        patch.embeddings_api_key !== undefined ||
        // Sem chave de embeddings própria, o OpenRouter reaproveita a do chat.
        (patch.api_key !== undefined && provider === 'openrouter'),
    },
  };
}

export interface ProviderTestInput {
  provider?: AiProvider;
  model?: string;
  api_key?: string;
}

export function parseProviderTest(
  body: unknown
): ConsoleResult<ProviderTestInput> {
  if (body === undefined || body === null) return { ok: true, data: {} };
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (key !== 'provider' && key !== 'model' && key !== 'api_key') {
      return fail(400, 'bad_request', `'${key}' is not a known field`);
    }
  }
  const out: ProviderTestInput = {};
  if (body.provider !== undefined) {
    if (!AI_PROVIDERS.includes(body.provider as AiProvider)) {
      return fail(
        400,
        'invalid_provider',
        "'provider' must be one of: openai, anthropic, openrouter"
      );
    }
    out.provider = body.provider as AiProvider;
  }
  if (body.model !== undefined) {
    if (
      typeof body.model !== 'string' ||
      !body.model.trim() ||
      body.model.length > MODEL_MAX_CHARS
    ) {
      return fail(400, 'invalid_model', "'model' must be a non-empty string");
    }
    out.model = body.model.trim();
  }
  if (body.api_key !== undefined) {
    if (
      typeof body.api_key !== 'string' ||
      !body.api_key.trim() ||
      body.api_key.length > KEY_MAX_CHARS
    ) {
      return fail(
        400,
        'invalid_key',
        "'api_key' must be a non-empty string; omit it to test the stored key"
      );
    }
    out.api_key = body.api_key.trim();
  }
  return { ok: true, data: out };
}

/**
 * Ping do provedor SEM gravar: valida a chave (candidata ou gravada) e faz
 * uma geração mínima com o modelo, para pegar também modelo inexistente
 * (no OpenRouter, `validateAiCredentials` só confere a chave). Gasta alguns
 * tokens da chave da plataforma. A chave nunca volta na resposta.
 */
/**
 * O teste do provedor gasta tokens da chave da plataforma: conta no
 * orçamento diário (SPEC 091 S-2), numa linha de uso sem conta e sem
 * usuário — entra no teto global, não no de nenhuma conta. Console e API
 * (`POST /assistant/test`) passam por aqui. Nunca lança.
 */
async function logTestUsage(
  ctx: AssistantAdminCtx,
  provider: AiProvider,
  model: string,
  usage: AiUsage | null
): Promise<void> {
  await logAssistantUsage(ctx.db, {
    accountId: null,
    userId: null,
    threadId: null,
    provider,
    model,
    usage,
    steps: 1,
  });
}

/**
 * Rastro do ping (F4B-4): quem gastou tokens da chave da plataforma, com que
 * modelo e se passou. Nunca a chave. Só quando o provedor foi chamado (sem
 * chave nenhuma, nada foi gasto).
 */
async function auditTest(
  ctx: AssistantAdminCtx,
  provider: AiProvider,
  model: string,
  failureCode?: string
): Promise<void> {
  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.test',
    payload: {
      provider,
      model,
      ok: failureCode === undefined,
      ...(failureCode ? { code: failureCode } : null),
      ...(ctx.keyId ? { keyId: ctx.keyId } : null),
    },
  });
}

export async function testAssistantProvider(
  ctx: AssistantAdminCtx,
  input: ProviderTestInput
): Promise<ConsoleResult<{ ok: true; provider: AiProvider; model: string }>> {
  let existing: StoredRow | null;
  try {
    existing = await readStoredRow(ctx);
  } catch {
    return fail(500, 'internal_error', 'Failed to load the configuration');
  }
  const provider: AiProvider =
    input.provider ??
    (AI_PROVIDERS.find((p) => p === existing?.provider) ||
      PLATFORM_ASSISTANT_DEFAULT_PROVIDER);
  const model =
    input.model ??
    (existing?.model?.trim() || PLATFORM_ASSISTANT_DEFAULT_MODEL);

  let apiKey = input.api_key ?? '';
  if (!apiKey) {
    if (!existing?.api_key) {
      return fail(400, 'invalid_key', 'Enter an API key to test.');
    }
    try {
      apiKey = decrypt(existing.api_key);
    } catch {
      return fail(
        400,
        'stored_key_unreadable',
        'The stored API key could not be decrypted: enter it again.'
      );
    }
  }

  try {
    await validateAiCredentials({ provider, model, apiKey });
    if (provider === 'openrouter') {
      const config: AiConfig = {
        provider,
        model,
        apiKey,
        systemPrompt: null,
        isActive: true,
        autoReplyEnabled: false,
        autoReplyMaxPerConversation: 1,
        handoffAgentId: null,
        embeddingsTarget: null,
        providerOptions: parseProviderOptions(existing?.provider_options),
      };
      const ping = await generateReply({
        config,
        systemPrompt: 'You are a connectivity check. Reply with the word: OK.',
        messages: [{ role: 'user', content: 'ping' }],
      });
      await logTestUsage(ctx, provider, model, ping.usage ?? null);
    }
  } catch (err) {
    // O provedor pode ter cobrado mesmo falhando: conta o que reportou.
    await logTestUsage(ctx, provider, model, partialOf(err)?.usage ?? null);
    const failure = aiFailure(err);
    await auditTest(
      ctx,
      provider,
      model,
      failure.ok ? undefined : failure.code
    );
    return failure;
  }
  await auditTest(ctx, provider, model);
  return { ok: true, data: { ok: true, provider, model } };
}
