import { describe, expect, it } from 'vitest';

import { buildTurnTelemetry, knownToolName } from './telemetry';

const D = 'dddddddd-0000-4000-8000-000000000001';
const C1 = 'cccccccc-0000-4000-8000-000000000001';
const C2 = 'cccccccc-0000-4000-8000-000000000002';

const BASE = {
  outcome: 'answered' as const,
  hits: [],
  toolCalls: [],
  latencyMs: 1200.4,
  streamed: false,
};

describe('buildTurnTelemetry', () => {
  it('nenhum texto passa: título, erro, argumento e nome inventado ficam de fora', () => {
    const t = buildTurnTelemetry({
      ...BASE,
      hits: [
        {
          chunkId: C1,
          documentId: D,
          title: 'SEGREDO título',
          score: 0.0312345678,
          origin: 'both',
          distance: 0.41,
          content: 'SEGREDO conteúdo',
        } as never,
        { chunkId: 'SEGREDO', documentId: D, title: null, score: 1 },
      ],
      toolCalls: [
        {
          id: 'SEGREDO',
          name: 'search_knowledge',
          status: 'ok',
          durationMs: 12.6,
          input: { query: 'SEGREDO' },
        },
        { id: 'x', name: 'SEGREDO do modelo', status: 'error', durationMs: 1 },
      ] as never,
    });
    expect(JSON.stringify(t)).not.toContain('SEGREDO');
    expect(t.retrieval).toEqual([
      {
        document_id: D,
        chunk_id: C1,
        score: 0.031235,
        origin: 'both',
        distance: 0.41,
      },
    ]);
    expect(t.tool_trace).toEqual([
      { name: 'search_knowledge', status: 'ok', duration_ms: 13 },
      { name: 'unknown', status: 'error', duration_ms: 1 },
    ]);
    expect(t.latency_ms).toBe(1200);
  });

  it('trecho repetido conta uma vez e a lista tem teto', () => {
    const hit = (chunkId: string) => ({
      chunkId,
      documentId: null,
      title: null,
      score: 0,
    });
    expect(
      buildTurnTelemetry({ ...BASE, hits: [hit(C1), hit(C2), hit(C1)] })
        .retrieval
    ).toHaveLength(2);
    const many = Array.from({ length: 40 }, (_, i) =>
      hit(`cccccccc-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`)
    );
    expect(buildTurnTelemetry({ ...BASE, hits: many }).retrieval).toHaveLength(
      20
    );
  });

  it('o motivo só existe quando não foi coberto; as medidas do stream, só com stream', () => {
    expect(
      buildTurnTelemetry({
        ...BASE,
        notCoveredReason: 'handoff',
        firstTextMs: 300,
        replaced: true,
      })
    ).toMatchObject({
      not_covered_reason: null,
      first_text_ms: null,
      replaced: false,
    });
    expect(
      buildTurnTelemetry({
        ...BASE,
        outcome: 'not_covered',
        notCoveredReason: 'link_guard',
        streamed: true,
        firstTextMs: 300,
        replaced: true,
      })
    ).toMatchObject({
      not_covered_reason: 'link_guard',
      first_text_ms: 300,
      replaced: true,
    });
  });

  it('id de prompt que não é UUID e número quebrado não passam', () => {
    expect(
      buildTurnTelemetry({
        ...BASE,
        promptVersionId: 'texto',
        latencyMs: NaN,
      })
    ).toMatchObject({ prompt_version_id: null, latency_ms: 0 });
  });
});

it('knownToolName: só o catálogo', () => {
  expect(knownToolName('get_channels_status')).toBe('get_channels_status');
  expect(knownToolName('drop_table')).toBe('unknown');
});
