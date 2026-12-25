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

// ---------- Stream (SPEC 093 §5.12) ----------------------------------------

/**
 * Nada do texto aparece antes de haver este tanto de resposta já conferida
 * (`stream-gate.ts`). A frase que o modelo escreve antes de pedir uma
 * ferramenta chegava à tela e sumia (a maior medida tinha 116 caracteres).
 * Medido em 2026-12-25, com o prompt do console: a taxa de substituição cai
 * de 5,0% para 0,6%, e o primeiro texto atrasa 0,07 s na mediana.
 */
export const ASSISTANT_STREAM_MIN_FIRST_CHARS = 160;

// ---------- Custo ----------------------------------------------------------

/**
 * Orçamento diário de tokens da PLATAFORMA (todas as contas somadas), dia
 * em America/Sao_Paulo. Espelho do DEFAULT de
 * `platform_assistant_config.daily_token_budget` (115); o console ajusta a
 * coluna, e este valor vale quando ela vem inválida.
 */
export const DEFAULT_PLATFORM_DAILY_TOKEN_BUDGET = 1_000_000;

/**
 * Teto diário de tokens POR CONTA, em % do orçamento diário da plataforma
 * (SPEC 091 S-2, A-6: "uma conta não consome o orçamento de todas").
 * Decidido NO BANCO (`claim_platform_assistant_message`, migração 118, que
 * espelha este valor como `v_account_pct`): a conta que gastou isso hoje
 * recebe `account_budget_exhausted`, e as outras seguem. Teto mínimo de 1
 * token; o 429 não expõe tokens (revelariam o orçamento global). Uso sem conta
 * (teste do provedor, conta excluída) conta só no teto global.
 */
export const ASSISTANT_ACCOUNT_DAILY_BUDGET_PERCENT = 15;

// ---------- Custo de um turno (SPEC 091 S-2) -------------------------------
//
// O assistente reenvia o contexto inteiro (prompt do console, trechos,
// histórico, resultados de ferramenta) a cada chamada ao modelo. Os limites
// padrão do agente das contas (4 passos, 8 ferramentas) davam um pior caso
// de 60–120 mil tokens por turno. Para o assistente: busca + até 2
// diagnósticos num passo e a resposta no seguinte cabem em 3 e 3. Turno que
// esgota os passos vira escalada (aceito pelo controle).

/** Chamadas ao modelo por turno do assistente (o agente das contas usa 4). */
export const PLATFORM_TURN_MAX_STEPS = 3;

/** Ferramentas executadas por turno do assistente (o agente das contas usa 8). */
export const PLATFORM_TURN_MAX_TOOL_CALLS = 3;

/** Mensagens do fio reenviadas ao modelo como histórico (antes 12). */
export const ASSISTANT_HISTORY_MESSAGES = 8;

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

/**
 * Escalada ABERTA esquecida sai com 180 dias (SPEC 091 S-1, rede de
 * segurança da purga). Na prática só vale quando o usuário continua
 * escrevendo no fio: com o fio parado, ele sai aos 90 dias e a escalada
 * órfã sai junto (CR-1 do code review: decisão de manter os 90 dias). Espelho de `v_open_days` em
 * `purge_platform_assistant` (118): a RPC não recebe este valor, para não
 * mudar a assinatura.
 */
export const ASSISTANT_OPEN_ESCALATION_MAX_DAYS = 180;

/** Linhas de `platform_assistant_usage`: 13 meses (compara ano a ano). */
export const ASSISTANT_USAGE_RETENTION_MONTHS = 13;
