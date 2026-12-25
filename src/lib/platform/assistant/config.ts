// ============================================================
// Configuração do assistente da plataforma (SPEC 091 A-3, A-18, §5.1).
//
// Linha única em `platform_assistant_config` (migração 115): RLS ligada e
// NENHUMA policy, `anon`/`authenticated` sem privilégio — só o cliente de
// service role (`supabaseAdmin()`) lê. Quem chama já passou por
// `requirePlatformOwner()` (console) ou resolveu conta, papel e plano pela
// sessão (widget, F3).
//
// A chave do provedor é DA PLATAFORMA (não é BYO): cifrada com o mesmo
// AES-256-GCM das chaves de conta (`whatsapp/encryption.ts`), decifrada só
// aqui, e NUNCA devolvida. `getPlatformAssistantStatus` é o que rota e tela
// podem mostrar: indicadores (`hasKey`), nunca o valor nem o texto cifrado.
//
// A-18: sem linha, sem chave ou desligado, o recurso não existe
// (`loadPlatformAssistantConfig` devolve null e o widget não aparece).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { resolveEmbeddingsTarget } from '@/lib/ai/embeddings';
import { parseProviderOptions } from '@/lib/ai/provider-options';
import {
  AI_PROVIDERS,
  type AiConfig,
  type AiProvider,
  type AiProviderOptions,
  type EmbeddingsProvider,
  type EmbeddingsTarget,
} from '@/lib/ai/types';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { decrypt } from '@/lib/whatsapp/encryption';

import { parseAssistantFeatures, type AssistantFeatures } from './features';
import {
  applyAssistantFeatureLocks,
  readAssistantFeatureLocks,
  type AssistantFeatureLocks,
} from './features-env';
import { DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET } from './limits';

export { DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET };

export const PLATFORM_ASSISTANT_CONFIG_TABLE = 'platform_assistant_config';

const EMBEDDINGS_PROVIDERS: readonly EmbeddingsProvider[] = [
  'openai',
  'openrouter',
];

interface ConfigRow {
  provider: string | null;
  model: string | null;
  api_key: string | null;
  embeddings_provider: string | null;
  embeddings_api_key: string | null;
  system_prompt: string | null;
  is_active: boolean | null;
  daily_token_budget: number | string | null;
  provider_options: unknown;
  /** Migração 128: aplicar ANTES deste código (sem a coluna, a leitura falha). */
  features: unknown;
  updated_at: string | null;
}

const CONFIG_COLUMNS =
  'provider, model, api_key, embeddings_provider, embeddings_api_key, ' +
  'system_prompt, is_active, daily_token_budget, provider_options, features, ' +
  'updated_at';

/** Configuração decifrada, pronta para o turno. Só existe no servidor. */
export interface PlatformAssistantConfig {
  provider: AiProvider;
  model: string;
  /** Chave da PLATAFORMA, em claro. Nunca sai do servidor nem vai para log. */
  apiKey: string;
  systemPrompt: string | null;
  isActive: boolean;
  embeddingsTarget: EmbeddingsTarget | null;
  providerOptions: AiProviderOptions;
  dailyTokenBudget: number;
  /**
   * Chaves de recurso (SPEC 093 E-19), já com a trava da stack aplicada
   * (`features-env.ts`); ausente no banco e sem variável = desligada.
   */
  features: AssistantFeatures;
}

/** O que uma rota pode devolver: estado e indicadores, nenhum segredo. */
export interface PlatformAssistantStatus {
  /** Linha existe, provedor e modelo válidos e há chave do provedor. */
  configured: boolean;
  /** `configured` e o interruptor ligado: o assistente existe (A-18). */
  active: boolean;
  hasKey: boolean;
  hasEmbeddingsKey: boolean;
  provider: AiProvider | null;
  model: string | null;
  embeddingsProvider: EmbeddingsProvider;
  systemPrompt: string | null;
  dailyTokenBudget: number;
  providerOptions: AiProviderOptions;
  /** O valor que vale: o do banco, com a trava da stack por cima. */
  features: AssistantFeatures;
  /** Chaves fixadas por variável de ambiente; o console não as muda. */
  featureLocks: AssistantFeatureLocks;
  updatedAt: string | null;
}

type Db = Pick<SupabaseClient, 'from'>;

function asProvider(raw: string | null): AiProvider | null {
  return AI_PROVIDERS.find((p) => p === raw) ?? null;
}

function asEmbeddingsProvider(raw: string | null): EmbeddingsProvider {
  return EMBEDDINGS_PROVIDERS.find((p) => p === raw) ?? 'openai';
}

/** Orçamento válido (> 0, finito); qualquer outra coisa vira o padrão. */
export function parseDailyTokenBudget(raw: unknown): number {
  const n = typeof raw === 'string' ? Number(raw) : raw;
  return typeof n === 'number' && Number.isFinite(n) && n > 0
    ? Math.floor(n)
    : DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET;
}

async function readRow(db: Db): Promise<ConfigRow | null> {
  const { data, error } = await db
    .from(PLATFORM_ASSISTANT_CONFIG_TABLE)
    .select(CONFIG_COLUMNS)
    .eq('id', true)
    .maybeSingle();
  if (error) throw error;
  return (data as unknown as ConfigRow | null) ?? null;
}

/**
 * Carrega e decifra a configuração para USO (turno do widget, teste do
 * console). `null` = o assistente não existe: sem linha, provedor/modelo
 * inválidos, sem chave, ou desligado (com `requireActive`, o padrão).
 *
 * Lança se o banco falhar ou se a chave do chat não decifrar
 * (`ENCRYPTION_KEY` trocada), para essa falha não parecer "não configurado"
 * — mesma regra de `loadAiConfig`. Chave de embeddings ilegível só desliga a
 * busca semântica (fica a léxica), com um aviso no log.
 */
export async function loadPlatformAssistantConfig(
  db: Db = supabaseAdmin(),
  opts: { requireActive?: boolean } = {}
): Promise<PlatformAssistantConfig | null> {
  const { requireActive = true } = opts;
  const row = await readRow(db);
  if (!row) return null;

  const provider = asProvider(row.provider);
  const model = row.model?.trim() ?? '';
  if (!provider || !model || !row.api_key) return null;
  const isActive = row.is_active === true;
  if (requireActive && !isActive) return null;

  let embeddingsApiKey: string | null = null;
  if (row.embeddings_api_key) {
    try {
      embeddingsApiKey = decrypt(row.embeddings_api_key);
    } catch {
      console.error(
        '[platform assistant] embeddings key could not be decrypted — check ENCRYPTION_KEY; semantic search is off until it is re-entered.'
      );
    }
  }

  const apiKey = decrypt(row.api_key);
  return {
    provider,
    model,
    apiKey,
    systemPrompt: row.system_prompt,
    isActive,
    embeddingsTarget: resolveEmbeddingsTarget({
      provider,
      apiKey,
      embeddingsProvider: asEmbeddingsProvider(row.embeddings_provider),
      embeddingsApiKey,
    }),
    providerOptions: parseProviderOptions(row.provider_options),
    dailyTokenBudget: parseDailyTokenBudget(row.daily_token_budget),
    features: applyAssistantFeatureLocks(parseAssistantFeatures(row.features)),
  };
}

/**
 * Alvo de embeddings da base do produto, independente do interruptor (o
 * proprietário indexa a base antes de ligar o assistente). Mesma regra D-3
 * da conta: chave própria de embeddings vence; sem ela, no OpenRouter, a
 * chave do chat é reaproveitada. Nunca lança.
 */
export async function loadPlatformEmbeddingsTarget(
  db: Db = supabaseAdmin()
): Promise<{ target: EmbeddingsTarget | null; corrupt: boolean }> {
  let row: ConfigRow | null;
  try {
    row = await readRow(db);
  } catch (err) {
    console.error(
      '[platform assistant] embeddings target not loaded (code',
      (err as { code?: string } | null)?.code ?? 'unknown',
      ')'
    );
    return { target: null, corrupt: false };
  }
  if (!row) return { target: null, corrupt: false };

  const provider = asProvider(row.provider);
  let embeddingsApiKey: string | null = null;
  if (row.embeddings_api_key) {
    try {
      embeddingsApiKey = decrypt(row.embeddings_api_key);
    } catch {
      console.error(
        '[platform assistant] embeddings key could not be decrypted — check ENCRYPTION_KEY.'
      );
      return { target: null, corrupt: true };
    }
  }
  let apiKey = '';
  if (!embeddingsApiKey && provider === 'openrouter' && row.api_key) {
    try {
      apiKey = decrypt(row.api_key);
    } catch {
      console.error(
        '[platform assistant] chat key could not be decrypted — check ENCRYPTION_KEY.'
      );
      return { target: null, corrupt: true };
    }
  }
  if (!provider) return { target: null, corrupt: false };
  return {
    target: resolveEmbeddingsTarget({
      provider,
      apiKey,
      embeddingsProvider: asEmbeddingsProvider(row.embeddings_provider),
      embeddingsApiKey,
    }),
    corrupt: false,
  };
}

/**
 * Estado para o console e para decidir se o widget existe. Não decifra nada
 * e não devolve chave nem texto cifrado: só `hasKey`/`hasEmbeddingsKey`.
 * Lança se o banco falhar (o chamador decide entre 500 e "não existe").
 */
export async function getPlatformAssistantStatus(
  db: Db = supabaseAdmin()
): Promise<PlatformAssistantStatus> {
  const row = await readRow(db);
  const provider = asProvider(row?.provider ?? null);
  const model = row?.model?.trim() || null;
  const hasKey = !!row?.api_key;
  const configured = !!(provider && model && hasKey);
  const featureLocks = readAssistantFeatureLocks();
  return {
    configured,
    active: configured && row?.is_active === true,
    hasKey,
    hasEmbeddingsKey: !!row?.embeddings_api_key,
    provider,
    model,
    embeddingsProvider: asEmbeddingsProvider(row?.embeddings_provider ?? null),
    systemPrompt: row?.system_prompt ?? null,
    dailyTokenBudget: parseDailyTokenBudget(row?.daily_token_budget),
    providerOptions: parseProviderOptions(row?.provider_options),
    features: applyAssistantFeatureLocks(
      parseAssistantFeatures(row?.features),
      featureLocks
    ),
    featureLocks,
    updatedAt: row?.updated_at ?? null,
  };
}

/**
 * A-18 em uma pergunta: o assistente existe? Falha de banco = não existe
 * (fecha), com log. Usado para esconder o widget e a barra de uso.
 */
export async function isPlatformAssistantAvailable(
  db: Db = supabaseAdmin()
): Promise<boolean> {
  try {
    return (await getPlatformAssistantStatus(db)).active;
  } catch (err) {
    console.error(
      '[platform assistant] status not loaded (code',
      (err as { code?: string } | null)?.code ?? 'unknown',
      ')'
    );
    return false;
  }
}

/**
 * A configuração da plataforma no formato que o motor da SPEC 089 consome
 * (`generateReply`, `KnowledgeStore`). Sem auto-reply, sem handoff para
 * agente e sem ferramentas da conta: as ferramentas da plataforma são
 * outras (diagnóstico, F3) e não passam por `tools_config`.
 */
export function toAgentConfig(config: PlatformAssistantConfig): AiConfig {
  return {
    provider: config.provider,
    model: config.model,
    apiKey: config.apiKey,
    systemPrompt: config.systemPrompt,
    isActive: config.isActive,
    autoReplyEnabled: false,
    autoReplyMaxPerConversation: 1,
    handoffAgentId: null,
    embeddingsTarget: config.embeddingsTarget,
    providerOptions: config.providerOptions,
  };
}
