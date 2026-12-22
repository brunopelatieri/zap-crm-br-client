import { describe, expect, it } from 'vitest';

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

/** Resposta da RPC `resolve_platform_assistant_escalation` (121). */
const rpcRow = (over: Record<string, unknown> = {}) => ({
  outcome: 'ok',
  changed: true,
  thread_closed: true,
  esc_account_id: ACC,
  esc_thread_id: TID,
  ...over,
});

describe('resolveEscalation (S-1, CR-3)', () => {
  it('uma RPC atômica resolve e fecha o fio; auditoria só com ids, com o ator do console', async () => {
    const fake = makeFakeDb((op) => {
      if (op.op === 'rpc') return { data: [rpcRow()] };
      return { data: row({ resolved_at: '2026-12-10T00:00:00Z' }) };
    });
    const r = await resolveEscalation(consoleAdminCtx(fake.db, OWNER), {
      id: EID,
    });
    expect(r).toMatchObject({
      ok: true,
      data: { changed: true, escalation: { id: EID, state: 'resolved' } },
    });
    // A escrita é UMA chamada de RPC (CR-3): nada de UPDATE solto em
    // escaladas nem em fios, que reabriria a janela entre as duas.
    const rpcs = fake.ops.filter((o) => o.op === 'rpc');
    expect(rpcs).toEqual([
      {
        table: 'resolve_platform_assistant_escalation',
        op: 'rpc',
        payload: { p_escalation_id: EID },
        filters: [],
      },
    ]);
    expect(
      fake.writes().filter((w) => w.op === 'update' || w.op === 'delete')
    ).toEqual([]);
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

  it('pela API o ator é a chave (A-14); sem fio, nada foi fechado', async () => {
    const fake = makeFakeDb((op) =>
      op.op === 'rpc'
        ? {
            data: rpcRow({ thread_closed: false, esc_thread_id: null }),
          }
        : { data: row({ thread_id: null, resolved_at: 'x' }) }
    );
    await resolveEscalation(
      apiAdminCtx({ db: fake.db, actor: 'api:zapcrm_platform_ab12' }),
      { id: EID }
    );
    expect(fake.audits()[0]).toMatchObject({
      actor: 'api:zapcrm_platform_ab12',
      payload: { threadId: null, threadClosed: false },
    });
  });

  it('o fio NÃO fechado pela RPC (nova escalada aberta nele) vai como threadClosed false', async () => {
    const fake = makeFakeDb((op) =>
      op.op === 'rpc'
        ? { data: [rpcRow({ thread_closed: false })] }
        : { data: row({ resolved_at: 'x' }) }
    );
    const r = await resolveEscalation(consoleAdminCtx(fake.db, OWNER), {
      id: EID,
    });
    expect(r).toMatchObject({ ok: true, data: { changed: true } });
    expect(fake.audits()[0].payload).toMatchObject({
      threadId: TID,
      threadClosed: false,
    });
  });

  it('já resolvida: idempotente, changed false, sem auditoria nova', async () => {
    const fake = makeFakeDb((op) =>
      op.op === 'rpc'
        ? { data: [rpcRow({ changed: false, thread_closed: false })] }
        : { data: row({ resolved_at: '2026-12-02T00:00:00Z' }) }
    );
    const r = await resolveEscalation(consoleAdminCtx(fake.db, OWNER), {
      id: EID,
    });
    expect(r).toMatchObject({
      ok: true,
      data: { changed: false, escalation: { state: 'resolved' } },
    });
    expect(fake.audits()).toHaveLength(0);
  });

  it('inexistente (RPC not_found), apagada no meio ou id inválido = 404', async () => {
    const notFound = makeFakeDb((op) =>
      op.op === 'rpc'
        ? {
            data: [
              rpcRow({
                outcome: 'not_found',
                changed: false,
                thread_closed: false,
                esc_account_id: null,
                esc_thread_id: null,
              }),
            ],
          }
        : { data: null }
    );
    expect(
      await resolveEscalation(consoleAdminCtx(notFound.db, OWNER), { id: EID })
    ).toMatchObject({ ok: false, status: 404 });

    // A RPC resolveu, mas a purga apagou a linha antes da leitura.
    const purged = makeFakeDb((op) =>
      op.op === 'rpc' ? { data: [rpcRow()] } : { data: null }
    );
    expect(
      await resolveEscalation(consoleAdminCtx(purged.db, OWNER), { id: EID })
    ).toMatchObject({ ok: false, status: 404 });
    expect(purged.audits()).toHaveLength(0);

    // Id inválido nem chega ao banco.
    const none = makeFakeDb(() => ({ data: null }));
    expect(
      await resolveEscalation(consoleAdminCtx(none.db, OWNER), { id: 'nope' })
    ).toMatchObject({ ok: false, status: 404 });
    expect(none.ops).toHaveLength(0);
  });

  it('erro da RPC (inclusive a 121 ainda não aplicada) = 500 sem detalhe e sem auditoria', async () => {
    const fake = makeFakeDb((op) =>
      op.op === 'rpc'
        ? { error: { code: 'PGRST202', message: 'function not found' } }
        : { data: row() }
    );
    const r = await resolveEscalation(consoleAdminCtx(fake.db, OWNER), {
      id: EID,
    });
    expect(r).toMatchObject({
      ok: false,
      status: 500,
      code: 'internal_error',
      error: 'Failed to resolve the escalation',
    });
    expect(fake.audits()).toHaveLength(0);
  });

  it('resposta da RPC malformada = 500 (nunca "resolvida" por engano)', async () => {
    for (const data of [null, [], [{ outcome: 'weird' }], 'ok']) {
      const fake = makeFakeDb((op) =>
        op.op === 'rpc' ? { data } : { data: row() }
      );
      expect(
        await resolveEscalation(consoleAdminCtx(fake.db, OWNER), { id: EID })
      ).toMatchObject({ ok: false, status: 500 });
      expect(fake.audits()).toHaveLength(0);
    }
  });
});
