import { describe, expect, it } from 'vitest';

import { consoleAdminCtx } from './context';
import {
  aggregateQuality,
  getAssistantQuality,
  parseQualityQuery,
  percentiles,
  type QualityRow,
} from './quality-service';
import { makeFakeDb } from './test-support';

const OWNER = { email: 'dono@zap.com', userId: 'u1' };
const NOW = new Date('2026-12-25T12:00:00Z');
const DOC_A = 'aaaaaaaa-0000-4000-8000-000000000001';
const DOC_B = 'bbbbbbbb-0000-4000-8000-000000000002';
const VERSION = 'cccccccc-0000-4000-8000-000000000003';

const row = (over: Partial<QualityRow> = {}): QualityRow => ({
  outcome: 'answered',
  not_covered_reason: null,
  rating: null,
  retrieval: [{ document_id: DOC_A, chunk_id: 'c1' }],
  tool_trace: [],
  latency_ms: 1000,
  first_text_ms: null,
  streamed: false,
  replaced: false,
  steps: 1,
  model: 'm1',
  prompt_version_id: VERSION,
  message_id: 'msg',
  thread_id: 'thr',
  created_at: '2026-12-25T10:00:00Z',
  ...over,
});

describe('parseQualityQuery', () => {
  it('padrão: 30 dias até hoje em São Paulo', () => {
    expect(parseQualityQuery(new URLSearchParams(), NOW)).toEqual({
      ok: true,
      data: { from: '2026-11-26', to: '2026-12-25' },
    });
  });

  it('recusa data impossível, ordem trocada, período longo e versão solta', () => {
    for (const q of [
      'from=2026-02-31',
      'to=ontem',
      'from=2026-12-02&to=2026-12-01',
      'from=2025-01-01&to=2026-12-01',
      'prompt_version=v4',
    ]) {
      expect(parseQualityQuery(new URLSearchParams(q), NOW)).toMatchObject({
        ok: false,
        status: 400,
      });
    }
  });
});

it('percentis pelo posto mais próximo', () => {
  expect(percentiles([])).toEqual({
    count: 0,
    avg: null,
    p50: null,
    p95: null,
  });
  expect(percentiles([40, 10, 30, 20])).toEqual({
    count: 4,
    avg: 25,
    p50: 20,
    p95: 40,
  });
});

describe('aggregateQuality', () => {
  const report = aggregateQuality({
    rows: [
      row({ rating: 1, streamed: true, first_text_ms: 200 }),
      row({
        rating: -1,
        message_id: 'bad',
        streamed: true,
        replaced: true,
        steps: 3,
        tool_trace: [
          { name: 'search_knowledge', status: 'ok' },
          { name: 'search_knowledge', status: 'error' },
        ],
      }),
      row({
        outcome: 'not_covered',
        not_covered_reason: 'step_limit',
        retrieval: [],
        message_id: null,
        thread_id: null,
        created_at: '2026-12-25T11:00:00Z',
      }),
      row({ outcome: 'provider_failed', message_id: null }),
      // Sem telemetria (avaliador, linha anterior à F1): não conta.
      row({ outcome: null }),
    ],
    reasons: new Map([['bad', 'incomplete']]),
    documents: [
      { id: DOC_A, title: 'Canais' },
      { id: DOC_B, title: 'Cobrança' },
    ],
    titles: new Map([[DOC_A, 'Canais']]),
  });

  it('taxas sobre as respostas gravadas', () => {
    expect(report.turns).toBe(4);
    expect(report.answers).toBe(3);
    expect(report.feedback).toMatchObject({
      up: 1,
      down: 1,
      up_rate: 0.3333,
      reasons: [{ reason: 'incomplete', count: 1 }],
    });
    expect(report.handoff).toEqual({
      total: 1,
      rate: 0.3333,
      by_reason: [{ reason: 'step_limit', count: 1 }],
    });
    expect(report.stream).toEqual({
      streamed: 2,
      replaced: 1,
      replaced_rate: 0.5,
    });
  });

  it('recuperação: sem trecho, mais e nunca recuperados', () => {
    expect(report.retrieval).toMatchObject({
      without_hits: 1,
      top_documents: [{ id: DOC_A, title: 'Canais', count: 3 }],
      never_retrieved: [{ id: DOC_B, title: 'Cobrança' }],
      never_retrieved_total: 1,
    });
  });

  it('latência, passos e ferramentas', () => {
    expect(report.latency.first_text.count).toBe(1);
    expect(report.steps).toEqual({
      avg_steps: 1.5,
      avg_tool_calls: 0.5,
      tools: [{ name: 'search_knowledge', calls: 2, errors: 1 }],
    });
  });

  it('lista 👎 e encaminhadas, da mais nova; conversa apagada sem atalho', () => {
    expect(report.flagged.map((f) => [f.outcome, f.thread_id])).toEqual([
      ['not_covered', null],
      ['answered', 'thr'],
    ]);
    expect(report.flagged[1]).toMatchObject({
      rating: 'down',
      reason: 'incomplete',
    });
  });
});

describe('getAssistantQuality', () => {
  const fake = () =>
    makeFakeDb((op) => {
      if (op.table === 'platform_assistant_usage') {
        return {
          data: [
            row({ rating: -1, message_id: 'bad' }),
            row({ model: 'm2', prompt_version_id: null }),
          ],
        };
      }
      if (op.table === 'platform_assistant_feedback') {
        return { data: [{ message_id: 'bad', reason: 'wrong' }] };
      }
      if (op.table === 'platform_kb_documents') {
        return {
          data: [
            { id: DOC_A, title: 'Canais', status: 'ready', is_enabled: true },
            { id: DOC_B, title: 'Velho', status: 'ready', is_enabled: false },
          ],
        };
      }
      return { data: [{ id: VERSION }] };
    });

  it('filtra por modelo, mas os filtros oferecem tudo do período', async () => {
    const db = fake();
    const r = await getAssistantQuality(consoleAdminCtx(db.db, OWNER), {
      from: '2026-12-01',
      to: '2026-12-25',
      model: 'm1',
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.turns).toBe(1);
    expect(r.data.filters).toEqual({
      models: ['m1', 'm2'],
      prompt_versions: [{ id: VERSION, label: 'v1' }],
    });
    // Documento desligado não é "nunca recuperado".
    expect(r.data.retrieval.never_retrieved).toEqual([]);
    expect(r.data.feedback.reasons).toEqual([{ reason: 'wrong', count: 1 }]);
    // Período em dias de São Paulo, com o `to` inteiro.
    expect(db.ops[0].filters).toEqual(
      expect.arrayContaining([
        ['created_at', 'gte', '2026-12-01T03:00:00.000Z'],
        ['created_at', 'lt', '2026-12-26T03:00:00.000Z'],
        ['outcome', 'not', null],
      ])
    );
  });

  it('não lê conversa, mensagem nem comentário', async () => {
    const db = fake();
    await getAssistantQuality(consoleAdminCtx(db.db, OWNER), {
      from: '2026-12-01',
      to: '2026-12-25',
    });
    const tables = db.ops.map((o) => o.table);
    expect(tables).not.toContain('platform_assistant_messages');
    expect(tables).not.toContain('platform_assistant_threads');
  });
});
