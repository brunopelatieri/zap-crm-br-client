// ============================================================
// Costura entre `/api/platform/v1/assistant/**` (SPEC 091 F4b) e os
// serviços do console (`admin/*-service.ts`).
//
// As rotas da v1 chamam as MESMAS funções do console, com o mesmo
// resultado e a mesma auditoria, trocando só o ator (`api:<prefixo>`,
// `apiAdminCtx`). O que existe aqui é o que a API faz de diferente do
// console, e só restringindo:
//
//   * a chave do provedor NUNCA entra nem sai: qualquer campo que pareça
//     chave, segredo ou senha é recusado com 400 `key_not_accepted`
//     (a chave só se troca no console, com a sessão do proprietário);
//   * o estado devolvido é uma lista explícita de campos, não o objeto do
//     serviço: um campo novo (e sensível) no serviço não vaza para a API
//     sem alguém decidir isso aqui;
//   * conversas saem sem o nome de quem perguntou (SPEC 091 §6: o que o MCP
//     lê pode chegar ao provedor do modelo; mesma decisão da F4a para
//     membros e e-mails);
//   * o teste do provedor só aceita `model`: chave nova ou outro provedor
//     (que mandaria a chave gravada a outro host) ficam para o console.
//
// Mensagens em inglês, `code` estável.
// ============================================================

import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import {
  isPlainObject,
  SECRETISH_FIELD,
  type AssistantAdminCtx,
} from './context';
import {
  getAssistantAdminState,
  parseAssistantConfigPatch,
  updateAssistantConfig,
  type AssistantAdminState,
  type AssistantConfigPatch,
  type ProviderTestInput,
} from './config-service';
import {
  parsePromptInput,
  updatePrompt,
  type PromptInput,
} from './prompt-service';
import type { ThreadListItem } from './threads-service';

function keyRefusal(field: string): ReturnType<typeof fail> {
  return fail(
    400,
    'key_not_accepted',
    `'${field}' is not accepted here: provider keys are set only in the console (/admin/assistant), never through the API.`
  );
}

/** Primeiro campo do corpo com cara de credencial, ou `null`. */
export function findSecretishField(body: Record<string, unknown>) {
  return Object.keys(body).find((k) => SECRETISH_FIELD.test(k)) ?? null;
}

/**
 * Rastro das tentativas de mandar chave ou trocar de provedor pela API
 * (F4B-4): `console.warn` estruturado com o ator (`api:<prefixo>`) e o
 * código, nunca o corpo nem o valor. As demais recusas (campo desconhecido,
 * valor inválido) não entram: seriam ruído.
 */
export function logRefusedWrite(
  actor: string,
  route: string,
  result: ConsoleResult<unknown>
): void {
  if (result.ok) return;
  if (result.code !== 'key_not_accepted' && result.code !== 'console_only') {
    return;
  }
  console.warn('[platform/api-v1] write refused', {
    actor,
    route,
    code: result.code,
  });
}

// ------------------------------------------------------------
// PATCH /assistant
// ------------------------------------------------------------

export interface V1ConfigPatch {
  config: AssistantConfigPatch | null;
  prompt: PromptInput | null;
}

const PROMPT_FIELDS = ['system_prompt', 'prompt_note'] as const;

/** Só o console troca de provedor (a chave gravada seguiria para outro host). */
const CONSOLE_ONLY_FIELDS = ['provider', 'embeddings_provider'] as const;

/**
 * Corpo do `PATCH /assistant`: os campos de configuração do console
 * (menos as chaves) e o prompt (`system_prompt`, `prompt_note`). Valida
 * TUDO antes de gravar qualquer coisa.
 */
export function parseV1ConfigPatch(
  body: unknown
): ConsoleResult<V1ConfigPatch> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  // `JSON.parse` cria `__proto__` como propriedade PRÓPRIA; copiada por
  // atribuição (`rest[k] = v`) ela trocaria o protótipo do objeto e faria
  // `api_key`/`provider` herdados passarem pelas barreiras abaixo (F4B-1).
  if (Object.prototype.hasOwnProperty.call(body, '__proto__')) {
    return fail(400, 'bad_request', "Unknown field '__proto__'");
  }
  const secretish = findSecretishField(body);
  if (secretish) return keyRefusal(secretish);

  // Trocar de provedor revalida e reenvia a chave GRAVADA ao host do novo
  // provedor: sem a sessão do proprietário, isso fica só no console.
  for (const field of CONSOLE_ONLY_FIELDS) {
    if (body[field] !== undefined) {
      return fail(
        400,
        'console_only',
        `'${field}' cannot be changed through the API: switching provider would send the stored key to another host. Use the console (/admin/assistant).`
      );
    }
  }

  if (body.prompt_note !== undefined && body.system_prompt === undefined) {
    return fail(400, 'bad_request', "'prompt_note' needs 'system_prompt'");
  }

  let prompt: PromptInput | null = null;
  if (body.system_prompt !== undefined) {
    const parsed = parsePromptInput({
      system_prompt: body.system_prompt,
      note: body.prompt_note,
    });
    if (!parsed.ok) return parsed;
    prompt = parsed.data;
  }

  // `fromEntries` define propriedades (nunca troca o protótipo), mesmo se o
  // guarda acima um dia for removido.
  const rest: Record<string, unknown> = Object.fromEntries(
    Object.entries(body).filter(
      ([k]) => !(PROMPT_FIELDS as readonly string[]).includes(k)
    )
  );
  let config: AssistantConfigPatch | null = null;
  if (Object.keys(rest).length > 0) {
    const parsed = parseAssistantConfigPatch(rest);
    if (!parsed.ok) return parsed;
    config = parsed.data;
  }

  if (!config && !prompt) {
    return fail(
      400,
      'bad_request',
      'Nothing to update: send at least one of system_prompt, model, daily_token_budget, deny_data_collection, is_active, features'
    );
  }
  return { ok: true, data: { config, prompt } };
}

/** O estado como a API o mostra (lista explícita de campos, nunca segredo). */
export function toV1State(state: AssistantAdminState) {
  return {
    configured: state.configured,
    active: state.active,
    hasKey: state.hasKey,
    hasEmbeddingsKey: state.hasEmbeddingsKey,
    provider: state.provider,
    model: state.model,
    embeddingsProvider: state.embeddingsProvider,
    systemPrompt: state.systemPrompt,
    dailyTokenBudget: state.dailyTokenBudget,
    providerOptions: state.providerOptions,
    features: state.features,
    featureLocks: state.featureLocks,
    updatedAt: state.updatedAt,
    defaults: state.defaults,
  };
}

export type V1State = ReturnType<typeof toV1State>;

export async function getV1AssistantState(
  ctx: AssistantAdminCtx
): Promise<V1State> {
  return toV1State(await getAssistantAdminState(ctx));
}

export interface V1PatchResult {
  state: V1State;
  reindexRecommended: boolean;
  /** `null` se o corpo não trazia prompt. `changed: false` = texto igual ao vivo. */
  prompt: { changed: boolean; version_id: string | null } | null;
}

/**
 * Grava a configuração e depois o prompt. A configuração vai primeiro
 * porque é a que valida contra o provedor (a que mais falha): se ela
 * recusar, nada foi gravado.
 */
export async function applyV1ConfigPatch(
  ctx: AssistantAdminCtx,
  patch: V1ConfigPatch
): Promise<ConsoleResult<V1PatchResult>> {
  let reindexRecommended = false;
  if (patch.config) {
    const result = await updateAssistantConfig(ctx, patch.config);
    if (!result.ok) return result;
    reindexRecommended = result.data.reindexRecommended;
  }
  let prompt: V1PatchResult['prompt'] = null;
  if (patch.prompt) {
    const result = await updatePrompt(ctx, patch.prompt);
    if (!result.ok) return result;
    prompt = result.data;
  }
  return {
    ok: true,
    data: {
      state: await getV1AssistantState(ctx),
      reindexRecommended,
      prompt,
    },
  };
}

// ------------------------------------------------------------
// POST /assistant/test
// ------------------------------------------------------------

/** Corpo opcional `{ model? }`. Chave e provedor ficam no console. */
export function parseV1ProviderTest(
  body: unknown
): ConsoleResult<ProviderTestInput> {
  if (body === undefined || body === null) return { ok: true, data: {} };
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  const secretish = findSecretishField(body);
  if (secretish) return keyRefusal(secretish);
  for (const k of Object.keys(body)) {
    if (k !== 'model') {
      return fail(
        400,
        'bad_request',
        `'${k}' is not accepted here: the test uses the stored provider and key; only 'model' can be tried`
      );
    }
  }
  if (body.model === undefined) return { ok: true, data: {} };
  if (
    typeof body.model !== 'string' ||
    !body.model.trim() ||
    body.model.length > 200
  ) {
    return fail(400, 'invalid_model', "'model' must be a non-empty string");
  }
  return { ok: true, data: { model: body.model.trim() } };
}

// ------------------------------------------------------------
// Conversas
// ------------------------------------------------------------

/** Conversa sem o nome de quem perguntou (dado pessoal; o `user_id` basta para agrupar). */
export function toV1Thread<T extends ThreadListItem>(
  thread: T
): Omit<T, 'user_name'> {
  const { user_name: _name, ...rest } = thread;
  void _name;
  return rest;
}
