// ============================================================
// Limites e padrões do assistente da plataforma (SPEC 091, valores da F0
// — `docs/spec-091-f0-estimativa-e-base.md` — ratificados pelo mantenedor
// em 2026-12-09). TODO número que governa custo ou retenção do assistente
// mora aqui, com nome; para ajustar, mude aqui (e, onde indicado, o
// espelho na migração 115).
//
// Por que não em `src/lib/limits/registry.ts`: aquele catálogo é o da
// integração Evolution (SPEC 069 §4.1), com cascata instância → conta →
// env → código e testes que exigem o prefixo `EVOLUTION_`. Estes limites
// não têm cascata: são da plataforma, iguais para todo cliente. A quota
// mensal POR PLANO é chave de plano (`assistant_messages_month`), não daqui.
//
// Puro: sem banco, sem rede.
// ============================================================

import type { AiProvider, AiProviderOptions } from '@/lib/ai/types';

// ---------- Provedor padrão (pré-preenchimento do console, ajustável) ----

export const PLATFORM_ASSISTANT_DEFAULT_PROVIDER: AiProvider = 'openrouter';

/** Espelho do DEFAULT de `platform_assistant_config.model` (115). */
export const PLATFORM_ASSISTANT_DEFAULT_MODEL = 'anthropic/claude-haiku-5.5';

/**
 * `deny_data_collection` ligado: o OpenRouter só roteia para provedores
 * que não retêm o prompt (`provider: { data_collection: 'deny' }` no corpo,
 * `providers/openrouter.ts`). Espelho do DEFAULT de
 * `platform_assistant_config.provider_options` (115).
 */
export const PLATFORM_ASSISTANT_DEFAULT_PROVIDER_OPTIONS: AiProviderOptions =
  Object.freeze({ denyDataCollection: true });

/**
 * Raciocínio desligado. O adaptador do OpenRouter não pede `reasoning`
 * (deixa o padrão do modelo, `providers/openrouter.ts`), e o padrão do
 * Haiku é não raciocinar: com o modelo padrão, o raciocínio já sai
 * desligado. Forçar `reasoning.enabled = false` na requisição é decisão da
 * composição do turno (F3), porque modelos que exigem raciocínio recusam.
 */
export const PLATFORM_ASSISTANT_REASONING = 'off' as const;

// ---------- Custo ----------------------------------------------------------

/**
 * Orçamento diário de tokens da PLATAFORMA (todas as contas somadas), dia
 * em America/Sao_Paulo. Espelho do DEFAULT de
 * `platform_assistant_config.daily_token_budget` (115); o console ajusta a
 * coluna, e este valor vale quando ela vem inválida.
 */
export const DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET = 1_000_000;

/**
 * Quota mensal quando o plano NÃO declara `assistant_messages_month`:
 * zero (falha fechada). Diferente de `knowledge_documents` e
 * `ai_tool_calls_month` (ausente = ilimitado): o custo é do SaaS, então o
 * plano que vende o assistente tem de dizer quanto. Espelho do
 * `COALESCE(..., 0)` de `claim_platform_assistant_message` (115).
 */
export const ASSISTANT_MESSAGES_MONTH_WHEN_ABSENT = 0;

/**
 * Mensagens por minuto, por usuário. EM MEMÓRIA, por instância
 * (`checkRateLimit`): com N réplicas, o teto efetivo é N × este valor. É
 * freio contra laço e clique repetido; o teto de custo é o diário abaixo.
 */
export const ASSISTANT_MESSAGES_PER_MINUTE = 10;

/**
 * Mensagens por dia (America/Sao_Paulo), por usuário. Decidido NO BANCO
 * (`claim_platform_assistant_message`, parâmetro `p_user_daily_limit`),
 * contando as linhas de `platform_assistant_usage` do usuário no dia: vale
 * entre réplicas e sobrevive a deploy.
 */
export const ASSISTANT_MESSAGES_PER_DAY = 40;

/** O limite em memória, no formato de `checkRateLimit`. */
export const ASSISTANT_RATE_LIMIT = Object.freeze({
  limit: ASSISTANT_MESSAGES_PER_MINUTE,
  windowMs: 60_000,
});

// ---------- Retenção (a purga é da F3/F6; os números são estes) -----------

/** Conteúdo das conversas e escaladas resolvidas: 90 dias. */
export const ASSISTANT_CONTENT_RETENTION_DAYS = 90;

/** Linhas de `platform_assistant_usage`: 13 meses (compara ano a ano). */
export const ASSISTANT_USAGE_RETENTION_MONTHS = 13;
