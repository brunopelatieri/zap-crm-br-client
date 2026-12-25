import { describe, expect, it } from 'vitest';

import {
  buildAssistantExport,
  exportApprovedAnswers,
  parseExportQuery,
  type ApprovedCase,
} from './export-service';
import { makeFakeDb, type RecordedOp } from './test-support';

const CASE: ApprovedCase = {
  question: 'Como conecto um canal?',
  answer: 'Abra Canais e clique em Conectar.',
  idealAnswer: null,
  sources: [{ title: 'Canais' }],
  rating: null,
  reason: null,
  model: 'anthropic/claude-haiku-5.5',
  promptVersion: 'v4',
};

const parse = (jsonl: string) =>
  jsonl
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe('parseExportQuery', () => {
  it('eval por padrão; formato desconhecido é erro', () => {
    const q = (s: string) => parseExportQuery(new URLSearchParams(s));
    expect(q('')).toEqual({ ok: true, data: { format: 'eval' } });
    expect(q('format=chat')).toEqual({ ok: true, data: { format: 'chat' } });
    expect(q('format=csv')).toMatchObject({ ok: false, status: 400 });
  });
});

describe('buildAssistantExport', () => {
  it('eval: só os campos do contrato, fontes sem document_id', () => {
    const out = buildAssistantExport(
      'eval',
      [
        {
          ...CASE,
          idealAnswer: 'Ideal',
          rating: 'down',
          reason: 'incomplete',
          sources: [
            {
              n: 1,
              title: 'Canais',
              section: 'Conectar',
              document_id: '11111111-1111-4111-8111-111111111111',
            },
            { title: 'Planos', section: null },
            { title: 'Planos' },
            { titulo: 'x' },
            null,
          ],
        },
      ],
      () => 'aa'
    );
    expect(parse(out.jsonl)).toEqual([
      {
        id: 'c-aa',
        question: CASE.question,
        answer: CASE.answer,
        ideal_answer: 'Ideal',
        sources: ['Canais › Conectar', 'Planos'],
        rating: 'down',
        reason: 'incomplete',
        model: 'anthropic/claude-haiku-5.5',
        prompt_version: 'v4',
      },
    ]);
    expect(out).toMatchObject({ lines: 1, linesChanged: 0, skipped: 0 });
  });

  it('chat: só o par, com a resposta ideal no lugar da resposta', () => {
    const out = buildAssistantExport('chat', [
      { ...CASE, idealAnswer: 'Ideal' },
    ]);
    expect(parse(out.jsonl)).toEqual([
      {
        messages: [
          { role: 'user', content: CASE.question },
          { role: 'assistant', content: 'Ideal' },
        ],
      },
    ]);
    const semIdeal = buildAssistantExport('chat', [CASE]);
    expect(semIdeal.jsonl).toContain(CASE.answer);
  });

  it('mascara de novo e conta LINHAS que mudaram, não campos', () => {
    const out = buildAssistantExport('eval', [
      {
        ...CASE,
        question: 'meu email é ana@exemplo.com',
        idealAnswer: 'Escreva para bia@exemplo.com',
      },
      {
        ...CASE,
        answer: 'Conta 11111111-1111-4111-8111-111111111111 ok',
      },
      { ...CASE, answer: '  Com espaço nas pontas \n' },
      { ...CASE, question: 'meu email é [e-mail]' },
    ]);
    expect(out.lines).toBe(4);
    expect(out.linesChanged).toBe(2);
    expect(out.jsonl).not.toContain('@exemplo.com');
    expect(out.jsonl).not.toContain('11111111-1111');
  });

  it('uma linha por registro mesmo com quebra no texto; vazia fica de fora', () => {
    const out = buildAssistantExport('eval', [
      { ...CASE, answer: 'a\nb' },
      { ...CASE, question: ' ' },
    ]);
    expect(out.jsonl.endsWith('\n')).toBe(true);
    expect(parse(out.jsonl)).toHaveLength(1);
    expect(out).toMatchObject({ lines: 1, skipped: 1 });
    expect(buildAssistantExport('chat', []).jsonl).toBe('');
  });

  it('a ordem sai do id sorteado, e id repetido é sorteado de novo', () => {
    const ids = ['bb', 'bb', 'aa'];
    const out = buildAssistantExport(
      'eval',
      [
        { ...CASE, question: 'primeira' },
        { ...CASE, question: 'segunda' },
      ],
      () => ids.shift()!
    );
    expect(parse(out.jsonl).map((l) => [l.id, l.question])).toEqual([
      ['c-aa', 'segunda'],
      ['c-bb', 'primeira'],
    ]);
  });
});

describe('exportApprovedAnswers', () => {
  const ACTOR = 'console:dono@zap.com';
  const T1 = '2026-12-20T10:00:00.000001+00:00';
  const T2 = '2026-12-20T10:05:00.000002+00:00';
  const rows: Record<string, unknown[]> = {
    platform_assistant_reviews: [
      { message_id: 'm-2', ideal_answer: 'Ideal 2' },
      { message_id: 'm-1', ideal_answer: null },
      // A conversa saiu entre as leituras.
      { message_id: 'm-gone', ideal_answer: 'x' },
      // Sem pergunta no mesmo instante.
      { message_id: 'm-3', ideal_answer: null },
    ],
    platform_assistant_usage: [
      { message_id: 'm-2', model: 'modelo-x', prompt_version_id: 'p-2' },
    ],
    platform_assistant_feedback: [
      { message_id: 'm-2', rating: -1, reason: 'incomplete' },
    ],
    platform_assistant_prompts: [{ id: 'p-1' }, { id: 'p-2' }],
  };
  const answers = [
    { id: 'm-1', thread_id: 't-1', content: 'R1', sources: [], created_at: T1 },
    { id: 'm-2', thread_id: 't-1', content: 'R2', sources: [], created_at: T2 },
    { id: 'm-3', thread_id: 't-2', content: 'R3', sources: [], created_at: T1 },
  ];
  const questions = [
    { thread_id: 't-1', content: 'P2', created_at: T2 },
    { thread_id: 't-1', content: 'P1', created_at: T1 },
  ];
  const respond = (op: RecordedOp) => {
    if (op.table === 'platform_assistant_messages') {
      const role = op.filters.find((f) => f[0] === 'role')?.[2];
      return { data: role === 'user' ? questions : answers };
    }
    return { data: rows[op.table] ?? [] };
  };

  it('só aprovadas, cada resposta com a pergunta do mesmo turno', async () => {
    const fake = makeFakeDb(respond);
    const res = await exportApprovedAnswers(
      { db: fake.db, actor: ACTOR, userId: 'u1' },
      { format: 'eval' }
    );
    if (!res.ok) throw new Error(res.error);
    const reviews = fake.ops.find(
      (o) => o.table === 'platform_assistant_reviews'
    );
    expect(reviews?.filters).toContainEqual(['verdict', 'eq', 'approved']);

    const byQuestion = new Map(
      parse(res.data.jsonl).map((l) => [l.question, l])
    );
    expect([...byQuestion.keys()].sort()).toEqual(['P1', 'P2']);
    expect(byQuestion.get('P1')).toMatchObject({
      answer: 'R1',
      ideal_answer: null,
      rating: null,
      model: null,
      prompt_version: null,
    });
    expect(byQuestion.get('P2')).toMatchObject({
      answer: 'R2',
      ideal_answer: 'Ideal 2',
      rating: 'down',
      reason: 'incomplete',
      model: 'modelo-x',
      prompt_version: 'v2',
    });
    expect(res.data).toMatchObject({ lines: 2, skipped: 1, truncated: false });
    // Nenhum identificador nem data.
    for (const leak of ['m-1', 'm-2', 't-1', 'p-2', '2026-12-20', 'dono@']) {
      expect(res.data.jsonl).not.toContain(leak);
    }
  });

  it('grava UMA linha de auditoria, só com contagens', async () => {
    const fake = makeFakeDb(respond);
    await exportApprovedAnswers(
      { db: fake.db, actor: 'api:zapcrm_x', userId: null, keyId: 'k-1' },
      { format: 'chat' }
    );
    expect(fake.audits()).toEqual([
      expect.objectContaining({
        actor: 'api:zapcrm_x',
        action: 'assistant.export',
        payload: {
          format: 'chat',
          lines: 2,
          linesChanged: 0,
          skipped: 1,
          truncated: false,
          keyId: 'k-1',
        },
      }),
    ]);
    expect(fake.writes()).toHaveLength(1);
  });

  it('nada aprovado: arquivo vazio, ainda auditado', async () => {
    const fake = makeFakeDb(() => ({ data: [] }));
    const res = await exportApprovedAnswers(
      { db: fake.db, actor: ACTOR, userId: 'u1' },
      { format: 'eval' }
    );
    expect(res).toMatchObject({ ok: true, data: { jsonl: '', lines: 0 } });
    expect(fake.audits()).toHaveLength(1);
  });

  it('banco falhou: 500, sem auditoria de exportação que não houve', async () => {
    const fake = makeFakeDb((op) =>
      op.table === 'platform_assistant_feedback'
        ? { error: { code: '57014' } }
        : respond(op)
    );
    const res = await exportApprovedAnswers(
      { db: fake.db, actor: ACTOR, userId: 'u1' },
      { format: 'eval' }
    );
    expect(res).toMatchObject({ ok: false, status: 500 });
    expect(fake.audits()).toEqual([]);
  });
});

describe('buildAssistantExport: marcas de citação (F2)', () => {
  it('tira [n] da resposta e da ideal, sem contar como linha mascarada', () => {
    const built = buildAssistantExport('eval', [
      {
        question: 'O que é [1]?',
        answer: 'Abra "Contatos" [1].',
        idealAnswer: 'Abra "Contatos" [1][2].',
        sources: [{ n: 1, title: 'Contatos', section: null }],
        rating: null,
        reason: null,
        model: null,
        promptVersion: null,
      },
    ]);
    expect(JSON.parse(built.jsonl)).toMatchObject({
      question: 'O que é [1]?',
      answer: 'Abra "Contatos".',
      ideal_answer: 'Abra "Contatos".',
      sources: ['Contatos'],
    });
    expect(built.linesChanged).toBe(0);
  });
});
