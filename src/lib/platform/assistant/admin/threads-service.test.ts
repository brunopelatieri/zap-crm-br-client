import { describe, expect, it } from 'vitest';

import { assistantFakeDb } from '../test-fake-db';
import { consoleAdminCtx } from './context';
import { makeFakeDb, type RecordedOp } from './test-support';
import {
  getAssistantThread,
  listAssistantThreads,
  parseThreadListQuery,
} from './threads-service';

const OWNER = { email: 'dono@zap.com', userId: 'u1' };
const TID = '22222222-2222-4222-8222-222222222222';

describe('parseThreadListQuery', () => {
  it('padrões e filtros válidos', () => {
    expect(parseThreadListQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { limit: 25, offset: 0 },
    });
    expect(
      parseThreadListQuery(
        new URLSearchParams('escalated=true&limit=50&offset=10')
      )
    ).toEqual({ ok: true, data: { escalated: true, limit: 50, offset: 10 } });
    expect(
      parseThreadListQuery(new URLSearchParams('status=closed'))
    ).toMatchObject({ ok: true, data: { status: 'closed' } });
  });

  it('valor inválido é erro, não padrão silencioso', () => {
    for (const q of [
      'escalated=talvez',
      'status=other',
      'limit=0',
      'limit=101',
      'offset=-1',
      'limit=abc',
    ]) {
      expect(parseThreadListQuery(new URLSearchParams(q))).toMatchObject({
        ok: false,
        status: 400,
      });
    }
  });
});

describe('listAssistantThreads', () => {
  it('traz nome da conta e do usuário, e sinaliza hasMore', async () => {
    const mk = (n: number) => ({
      id: `${n}`,
      account_id: 'acc',
      user_id: 'usr',
      status: 'open',
      escalated_at: null,
      last_message_at: null,
      created_at: 't',
      accounts: { name: 'Loja X' },
    });
    const fake = makeFakeDb((op: RecordedOp) => {
      if (op.table === 'platform_assistant_threads') {
        return { data: [mk(1), mk(2), mk(3)] };
      }
      if (op.table === 'profiles') {
        return { data: [{ user_id: 'usr', full_name: 'Maria' }] };
      }
      return { data: null };
    });
    const r = await listAssistantThreads(consoleAdminCtx(fake.db, OWNER), {
      limit: 2,
      offset: 0,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.threads).toHaveLength(2);
    expect(r.data.hasMore).toBe(true);
    expect(r.data.threads[0]).toMatchObject({
      account_name: 'Loja X',
      user_name: 'Maria',
    });
  });

  it('filtra escaladas por status', async () => {
    const fake = makeFakeDb(() => ({ data: [] }));
    await listAssistantThreads(consoleAdminCtx(fake.db, OWNER), {
      escalated: true,
      limit: 10,
      offset: 0,
    });
    expect(fake.ops[0].filters).toContainEqual(['status', 'eq', 'escalated']);
  });
});

describe('filtros da SPEC 093', () => {
  it('lê rating, outcome e review; valor fora da lista é 400', () => {
    expect(
      parseThreadListQuery(
        new URLSearchParams('rating=down&outcome=not_covered&review=approved')
      )
    ).toMatchObject({
      ok: true,
      data: { rating: 'down', outcome: 'not_covered', review: 'approved' },
    });
    for (const q of ['rating=1', 'outcome=ok', 'review=pending']) {
      expect(parseThreadListQuery(new URLSearchParams(q))).toMatchObject({
        ok: false,
        status: 400,
      });
    }
  });

  it('filtra no banco, com inner join na tabela relacionada', async () => {
    const selects: string[] = [];
    const filters: [string, unknown][] = [];
    const chain: Record<string, unknown> = {};
    for (const name of ['order', 'range']) chain[name] = () => chain;
    chain.select = (cols: string) => {
      selects.push(cols);
      return chain;
    };
    chain.eq = (column: string, value: unknown) => {
      filters.push([column, value]);
      return chain;
    };
    chain.then = (resolve: (v: unknown) => unknown) =>
      Promise.resolve({ data: [], error: null }).then(resolve);
    const db = { from: () => chain } as never;

    await listAssistantThreads(consoleAdminCtx(db, OWNER), {
      rating: 'down',
      outcome: 'not_covered',
      review: 'approved',
      limit: 10,
      offset: 0,
    });
    expect(selects[0]).toContain('platform_assistant_feedback!inner(rating)');
    expect(selects[0]).toContain('platform_assistant_usage!inner(outcome)');
    expect(selects[0]).toContain(
      'platform_assistant_messages!inner(platform_assistant_reviews!inner(verdict))'
    );
    expect(filters).toEqual([
      ['platform_assistant_feedback.rating', -1],
      ['platform_assistant_usage.outcome', 'not_covered'],
      [
        'platform_assistant_messages.platform_assistant_reviews.verdict',
        'approved',
      ],
    ]);
  });

  it('a leitura traz o voto e a marca de cada resposta, sem quem marcou', async () => {
    const { db } = assistantFakeDb({
      platform_assistant_threads: [
        { id: TID, account_id: 'a', user_id: 'u', status: 'open' },
      ],
      platform_assistant_messages: [
        {
          id: 'm1',
          thread_id: TID,
          role: 'user',
          content: 'p',
          created_at: '1',
        },
        {
          id: 'm2',
          thread_id: TID,
          role: 'assistant',
          content: 'r',
          created_at: '1',
        },
      ],
      platform_assistant_feedback: [
        {
          message_id: 'm2',
          thread_id: TID,
          rating: -1,
          reason: 'wrong',
          comment: 'não era isso',
        },
      ],
      platform_assistant_reviews: [
        {
          message_id: 'm2',
          verdict: 'approved',
          ideal_answer: 'a certa',
          reviewed_by: 'console:dono@zap.com',
        },
      ],
    });
    const r = await getAssistantThread(consoleAdminCtx(db, OWNER), { id: TID });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.messages[0]).toMatchObject({ feedback: null, review: null });
    expect(r.data.messages[1]).toMatchObject({
      feedback: { rating: 'down', reason: 'wrong', comment: 'não era isso' },
      review: { verdict: 'approved', ideal_answer: 'a certa' },
    });
    expect(JSON.stringify(r.data)).not.toContain('console:');
  });
});

describe('getAssistantThread', () => {
  it('id inválido e inexistente são 404', async () => {
    const fake = makeFakeDb(() => ({ data: null }));
    const ctx = consoleAdminCtx(fake.db, OWNER);
    expect(await getAssistantThread(ctx, { id: 'x' })).toMatchObject({
      status: 404,
    });
    expect(await getAssistantThread(ctx, { id: TID })).toMatchObject({
      status: 404,
    });
  });

  it('mensagens saem como texto puro; conteúdo não-string vira vazio', async () => {
    const html = '<img src=x onerror=alert(1)>';
    const fake = makeFakeDb((op) => {
      if (op.table === 'platform_assistant_threads') {
        return {
          data: {
            id: TID,
            account_id: 'a',
            user_id: 'u',
            status: 'escalated',
            escalated_at: 't',
            last_message_at: 't',
            created_at: 't',
            accounts: [{ name: 'Conta' }],
          },
        };
      }
      if (op.table === 'platform_assistant_messages') {
        return {
          data: [
            {
              id: 'm1',
              role: 'user',
              content: html,
              sources: null,
              tool_calls: null,
              created_at: 't',
            },
            {
              id: 'm2',
              role: 'assistant',
              content: { evil: true },
              sources: [1],
              tool_calls: [],
              created_at: 't',
            },
          ],
        };
      }
      return { data: { full_name: 'Maria' } };
    });
    const r = await getAssistantThread(consoleAdminCtx(fake.db, OWNER), {
      id: TID,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.thread).toMatchObject({
      account_name: 'Conta',
      user_name: 'Maria',
      status: 'escalated',
    });
    expect(r.data.messages[0].content).toBe(html); // texto cru: quem exibe escapa
    expect(typeof r.data.messages[0].content).toBe('string');
    expect(r.data.messages[0].sources).toEqual([]);
    expect(r.data.messages[1].content).toBe('');
  });

  it('D-1: pergunta antes da resposta com o mesmo created_at', async () => {
    const msg = (id: string, role: string, content: string, s: number) => ({
      id,
      thread_id: TID,
      role,
      content,
      created_at: `2026-12-25T10:00:0${s}Z`,
    });
    // A ordem das linhas semeadas é a invertida: sem desempate, ela vaza.
    const { db } = assistantFakeDb({
      platform_assistant_threads: [
        { id: TID, account_id: 'a', user_id: 'u', status: 'open' },
      ],
      platform_assistant_messages: [
        msg('m2', 'assistant', 'resposta 1', 1),
        msg('m1', 'user', 'pergunta 1', 1),
        msg('m4', 'assistant', 'resposta 2', 2),
        msg('m3', 'user', 'pergunta 2', 2),
      ],
    });
    const r = await getAssistantThread(consoleAdminCtx(db, OWNER), { id: TID });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.messages.map((m) => m.content)).toEqual([
      'pergunta 1',
      'resposta 1',
      'pergunta 2',
      'resposta 2',
    ]);
  });
});
