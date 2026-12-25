// ============================================================
// Telemetria de um turno do Assistente (SPEC 093 E-15, §5.8).
//
// Vai para as colunas novas de `platform_assistant_usage` (migração 128) e
// fica 13 meses, muito além dos 90 dias da conversa. Por isso só entram
// identificadores, números e valores de LISTA FECHADA: nenhum texto de
// pergunta, resposta, argumento, resultado ou título. Este módulo não recebe
// o que não pode guardar e descarta o que não reconhece, em vez de confiar em
// quem chama.
//
// Limite conhecido: uma linha de uso só existe quando houve consumo. Falha
// do provedor sem nenhum token gasto não vira linha (ela contaria no teto
// diário de mensagens do usuário, que é a contagem dessas linhas).
//
// Puro: sem banco, sem rede.
// ============================================================

import { isUuid } from '@/lib/api/uuid';
import type { GenerateResult, KnowledgeSource } from '@/lib/ai/types';

import { PLATFORM_DIAGNOSTIC_TOOLS } from './diagnostic-tools';
import type { ScreenModule } from './screen/catalog';

export type TurnOutcomeCode =
  'answered' | 'not_covered' | 'provider_failed' | 'record_failed';

export type NotCoveredReason =
  'handoff' | 'step_limit' | 'empty' | 'link_guard';

/** O formato das colunas (e das chaves de `p_telemetry`). */
export interface TurnTelemetry {
  outcome: TurnOutcomeCode;
  not_covered_reason: NotCoveredReason | null;
  prompt_version_id: string | null;
  retrieval: {
    document_id: string | null;
    chunk_id: string;
    score: number | null;
    origin: 'semantic' | 'lexical' | 'both' | null;
    distance: number | null;
  }[];
  tool_trace: {
    name: string;
    status: 'ok' | 'error' | 'simulated';
    duration_ms: number;
  }[];
  latency_ms: number;
  first_text_ms: number | null;
  streamed: boolean;
  replaced: boolean;
  /** Só o módulo da tela (E-11); nunca fato, rota ou referência. */
  screen_module: ScreenModule | null;
}

export interface TurnTelemetryInput {
  outcome: TurnOutcomeCode;
  notCoveredReason?: NotCoveredReason | null;
  promptVersionId?: string | null;
  /** Trechos que entraram no prompt e os que as buscas do modelo trouxeram. */
  hits: readonly KnowledgeSource[];
  toolCalls: GenerateResult['toolCalls'];
  latencyMs: number;
  /** Só com stream: do início do turno à primeira linha da resposta. */
  firstTextMs?: number | null;
  streamed: boolean;
  replaced?: boolean;
  screenModule?: ScreenModule | null;
}

const MAX_HITS = 20;
const MAX_TOOLS = 10;
const ORIGINS = ['semantic', 'lexical', 'both'] as const;
const TOOL_STATUS = ['ok', 'error', 'simulated'] as const;
const TOOL_NAMES: ReadonlySet<string> = new Set([
  'search_knowledge',
  ...PLATFORM_DIAGNOSTIC_TOOLS,
]);

/** Nome do catálogo; o que o modelo inventou vira `unknown` (pode ser texto). */
export function knownToolName(name: string): string {
  return TOOL_NAMES.has(name) ? name : 'unknown';
}

const ms = (n: number): number =>
  Number.isFinite(n) ? Math.min(Math.max(0, Math.round(n)), 86_400_000) : 0;

const decimal = (n: number | null | undefined): number | null =>
  typeof n === 'number' && Number.isFinite(n)
    ? Math.round(n * 1e6) / 1e6
    : null;

export function buildTurnTelemetry(input: TurnTelemetryInput): TurnTelemetry {
  const seen = new Set<string>();
  const retrieval: TurnTelemetry['retrieval'] = [];
  for (const h of input.hits) {
    if (retrieval.length >= MAX_HITS) break;
    if (!isUuid(h.chunkId) || seen.has(h.chunkId)) continue;
    seen.add(h.chunkId);
    retrieval.push({
      document_id: isUuid(h.documentId) ? h.documentId : null,
      chunk_id: h.chunkId,
      score: decimal(h.score),
      origin: ORIGINS.find((o) => o === h.origin) ?? null,
      distance: decimal(h.distance),
    });
  }
  return {
    outcome: input.outcome,
    not_covered_reason:
      input.outcome === 'not_covered' ? (input.notCoveredReason ?? null) : null,
    prompt_version_id: isUuid(input.promptVersionId)
      ? input.promptVersionId
      : null,
    retrieval,
    tool_trace: (input.toolCalls ?? []).slice(0, MAX_TOOLS).map((c) => ({
      name: knownToolName(c.name),
      status: TOOL_STATUS.find((s) => s === c.status) ?? 'error',
      duration_ms: ms(c.durationMs),
    })),
    latency_ms: ms(input.latencyMs),
    first_text_ms:
      input.streamed && typeof input.firstTextMs === 'number'
        ? ms(input.firstTextMs)
        : null,
    streamed: input.streamed,
    replaced: input.streamed && input.replaced === true,
    screen_module: input.screenModule ?? null,
  };
}
