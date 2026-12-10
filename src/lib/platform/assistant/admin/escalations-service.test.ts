import { describe, expect, it, vi } from 'vitest';

import { apiAdminCtx, consoleAdminCtx } from './context';
import {
  listEscalations,
  parseEscalationListQuery,
  parseEscalationPatch,
  resolveEscalation,
} from './escalations-service';
import { makeFakeDb, type RecordedOp } from './test-support';

const OWNER = { email: 'dono@zap.com', userId: 'u1' };
const EID = '33333333-3333-4333-8333-333333333333';
const TID = '22222222-2222-4222-8222-222222222222';
const ACC = '11111111-1111-4111-8111-111111111111';

const row = (over: Record<string, unknown> = {}) => ({
  id: EID,
  account_id: ACC,
  user_id: 'usr',
  thread_id: TID,
  source: 'assistant',
  locale: 'pt-BR',
  summary: 'The assistant could not answer. First question: [telefone]',
  created_at: '2026-12-01T00:00:00Z',
  resolved_at: null,
  accounts: { name: 'Loja X' },
  ...over,
});

describe('parseEscalationListQuery', () => {
  it('padrão: abertas, 25, offset 0', () => {
    expect(parseEscalationListQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { state: 'open', limit: 25, offset: 0 },
    });
    expect(
      parseEscalationListQuery(new URLSearchParams('state=all&limit=100'))
    ).toMatchObject({ ok: true, data: { state: 'all', limit: 100 } });
  });

  it('valor inválido é 400', () => {
    for (const q of ['state=closed', 'limit=0', 'limit=101', 'offset=-1']) {
      expect(parseEscalationListQuery(new URLSearchParams(q))).toMatchObject({
        ok: false,
        status: 400,
      });
    }
  });
});

describe('listEscalations', () => {
  it('abertas por padrão, mais nova primeiro, sem e-mail nem nome', async () => {
    const fake = makeFakeDb((op: RecordedOp) =>
      op.table === 'platform_assistant_escalations'
        ? { data: [row(), row({ id: 'x2' }), row({ id: 'x3' })] }
        : { data: null }
    );
    const r = await listEscalations(consoleAdminCtx(fake.db, OWNER), {
      state: 'open',
      limit: 2,
      offset: 0,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.hasMore).toBe(true);
    expect(r.data.escalations).toHaveLength(2);
    expect(r.data.escalations[0]).toEqual({
      id: EID,
      account_id: ACC,
      account_name: 'Loja X',
      user_id: 'usr',
      thread_id: TID,
      source: 'assistant',
      locale: 'pt-BR',
      summary: 'The assistant could not answer. First question: [telefone]',
      state: 'open',
      created_at: '2026-12-01T00:00:00Z',
      resolved_at: null,
    });
    expect(JSON.stringify(r.data)).not.toMatch(/email|user_name/);
    expect(fake.ops[0].filters).toContainEqual(['resolved_at', 'is', null]);
    // Só a tabela de escaladas: nada de profiles (nome/e-mail).
    expect(fake.ops.map((o) => o.table)).toEqual([
      'platform_assistant_escalations',
    ]);
  });

  it('state=resolved filtra as resolvidas; all não filtra', async () => {
    const fake = makeFakeDb(() => ({ data: [] }));
    const ctx = consoleAdminCtx(fake.db, OWNER);
    await listEscalations(ctx, { state: 'resolved', limit: 5, offset: 0 });
    await listEscalations(ctx, { state: 'all', limit: 5, offset: 0 });
    expect(fake.ops[0].filters).toContainEqual(['resolved_at', 'not', null]);
    expect(fake.ops[1].filters).toEqual([]);
  });

  it('erro de banco = 500 sem detalhe', async () => {
    const fake = makeFakeDb(() => ({ error: { message: 'boom' } }));
    expect(
      await listEscalations(consoleAdminCtx(fake.db, OWNER), {
        state: 'open',
        limit: 5,
        offset: 0,
      })
    ).toMatchObject({ ok: false, status: 500, code: 'internal_error' });
  });
});

describe('parseEscalationPatch', () => {
  it('só { resolved: true }', () => {
    expect(parseEscalationPatch({ resolved: true })).toEqual({
      ok: true,
      data: { resolved: true },
    });
    for (const body of [
      undefined,
      null,
      [],
      {},
      { resolved: false },
      { resolved: 'true' },
      { resolved: true, summary: 'x' },
    ]) {
      expect(parseEscalationPatch(body)).toMatchObject({
        ok: false,
        status: 400,
      });
    }
  });
});

describe('resolveEscalation (S-1)', () => {
  it('grava resolved_at, fecha o fio escalado e audita só ids, com o ator do console', async () => {
    const fake = makeFakeDb((op) => {
      if (op.table === 'platform_assistant_escalations' && op.op === 'update') {
        return { data: row({ resolved_at: '2026-12-10T00:00:00Z' }) };
      }
      if (op.table === 'platform_assistant_threads' && op.op === 'update') {
        return { data: { id: TID } };
      }
      return { data: null };
    });
    const r = await resolveEscalation(consoleAdminCtx(fake.db, OWNER), {
      id: EID,
    });
    expect(r).toMatchObject({
      ok: true,
      data: { changed: true, escalation: { id: EID, state: 'resolved' } },
    });
    const [esc, thread] = fake.writes();
    expect(esc.table).toBe('platform_assistant_escalations');
    expect(esc.payload).toEqual({ resolved_at: expect.any(String) });
    // Condicional: só resolve a que ainda está aberta.
    expect(esc.filters).toEqual([
      ['id', 'eq', EID],
      ['resolved_at', 'is', null],
    ]);
    expect(thread).toMatchObject({
      table: 'platform_assistant_threads',
      payload: { status: 'closed' },
      filters: [
        ['id', 'eq', TID],
        ['status', 'eq', 'escalated'],
      ],
    });
    const audits = fake.audits();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actor: 'console:dono@zap.com',
      action: 'assistant.escalation.resolve',
      account_id: ACC,
      payload: { escalationId: EID, threadId: TID, threadClosed: true },
    });
    expect(JSON.stringify(audits[0])).not.toContain('telefone');
  });

  it('pela API o ator é a chave (A-14)', async () => {
    const fake = makeFakeDb((op) =>
      op.op === 'update' && op.table === 'platform_assistant_escalations'
        ? { data: row({ thread_id: null, resolved_at: 'x' }) }
        : { data: null }
    );
    await resolveEscalation(
      apiAdminCtx({ db: fake.db, actor: 'api:zapcrm_platform_ab12' }),
      { id: EID }
    );
    // Sem fio (apagado pelo usuário): nada a fechar.
    expect(fake.writes().map((w) => w.table)).toEqual([
      'platform_assistant_escalations',
      'platform_audit_log',
    ]);
    expect(fake.audits()[0]).toMatchObject({
      actor: 'api:zapcrm_platform_ab12',
      payload: { threadId: null, threadClosed: false },
    });
  });

  it('já resolvida: idempotente, changed false, sem auditoria nova', async () => {
    const fake = makeFakeDb((op) => {
      if (op.op === 'update') return { data: null };
      return { data: row({ resolved_at: '2026-12-02T00:00:00Z' }) };
    });
    const r = await resolveEscalation(consoleAdminCtx(fake.db, OWNER), {
      id: EID,
    });
    expect(r).toMatchObject({
      ok: true,
      data: { changed: false, escalation: { state: 'resolved' } },
    });
    expect(fake.audits()).toHaveLength(0);
  });

  it('inexistente ou id inválido = 404', async () => {
    const fake = makeFakeDb(() => ({ data: null }));
    const ctx = consoleAdminCtx(fake.db, OWNER);
    expect(await resolveEscalation(ctx, { id: EID })).toMatchObject({
      ok: false,
      status: 404,
    });
    expect(await resolveEscalation(ctx, { id: 'nope' })).toMatchObject({
      ok: false,
      status: 404,
    });
  });

  it('falha ao fechar o fio não desfaz a resolução', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = makeFakeDb((op) => {
      if (op.table === 'platform_assistant_escalations') {
        return { data: row({ resolved_at: 'x' }) };
      }
      if (op.table === 'platform_assistant_threads') {
        return { error: { code: '500', message: 'x' } };
      }
      return { data: null };
    });
    const r = await resolveEscalation(consoleAdminCtx(fake.db, OWNER), {
      id: EID,
    });
    expect(r).toMatchObject({ ok: true, data: { changed: true } });
    expect(fake.audits()[0].payload).toMatchObject({ threadClosed: false });
  });
});
