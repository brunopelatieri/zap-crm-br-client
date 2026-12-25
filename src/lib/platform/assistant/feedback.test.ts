import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

import { loadThreadFeedback, parseFeedbackBody, setFeedback } from './feedback';
import { assistantFakeDb } from './test-fake-db';

const OWNER = {
  accountId: 'aaaaaaaa-0000-4000-8000-000000000001',
  userId: '11111111-0000-4000-8000-000000000001',
};
const MESSAGE = 'c2c2c2c2-0000-4000-8000-000000000002';

const rpcDb = (result: unknown) => {
  const rpc = vi.fn(async (_name: string, _args: Record<string, unknown>) => ({
    data: result,
    error: null,
  }));
  return { db: { rpc } as unknown as SupabaseClient, rpc };
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('parseFeedbackBody', () => {
  it('aceita nota, troca por null e detalhe só em down', () => {
    expect(parseFeedbackBody({ rating: 'up' })).toEqual({
      ok: true,
      value: { rating: 'up', reason: null, comment: null },
    });
    expect(
      parseFeedbackBody({ rating: 'down', reason: 'other', comment: '  ' })
    ).toEqual({
      ok: true,
      value: { rating: 'down', reason: 'other', comment: null },
    });
    expect(parseFeedbackBody({ rating: 'up', reason: null }).ok).toBe(true);
  });

  it('recusa lista, texto solto e detalhe fora de down', () => {
    for (const body of [
      null,
      [],
      'x',
      { rating: 'up', comment: 'oi' },
      { rating: 'down', reason: 'constructor' },
    ]) {
      expect(parseFeedbackBody(body).ok).toBe(false);
    }
  });
});

describe('setFeedback', () => {
  it('mascara o comentário antes de gravar, com o nome do usuário', async () => {
    const { db, rpc } = rpcDb([{ outcome: 'ok', rating: -1 }]);
    const res = await setFeedback(
      db,
      OWNER,
      MESSAGE,
      {
        rating: 'down',
        reason: 'wrong',
        comment: 'Maria Souza escreve: maria@acme.com',
      },
      { userName: 'Maria Souza' }
    );
    expect(res).toEqual({ outcome: 'ok', rating: 'down' });
    const comment = String(rpc.mock.calls[0][1].p_comment);
    expect(comment).not.toContain('maria@acme.com');
    expect(comment).not.toContain('Maria Souza');
  });

  it('o comentário mascarado nunca passa de 500 nem termina em meio par', async () => {
    const { db, rpc } = rpcDb([{ outcome: 'ok', rating: -1 }]);
    await setFeedback(db, OWNER, MESSAGE, {
      rating: 'down',
      reason: null,
      // E-mails curtos viram marcadores maiores: o texto cresce ao mascarar.
      comment: `${'a@b.co '.repeat(60)}${'x'.repeat(60)}`.slice(0, 500),
    });
    const comment = String(rpc.mock.calls[0][1].p_comment);
    expect(comment.length).toBeLessThanOrEqual(500);
    expect(/\p{Cs}/u.test(comment)).toBe(false);
  });

  it('mensagem alheia, erro e id inválido', async () => {
    const input = { rating: 'up' as const, reason: null, comment: null };
    expect(
      await setFeedback(
        rpcDb([{ outcome: 'message_not_found' }]).db,
        OWNER,
        MESSAGE,
        input
      )
    ).toEqual({ outcome: 'not_found' });
    expect(await setFeedback(rpcDb(null).db, OWNER, MESSAGE, input)).toEqual({
      outcome: 'error',
    });
    const { db, rpc } = rpcDb(null);
    expect(await setFeedback(db, OWNER, 'x', input)).toEqual({
      outcome: 'not_found',
    });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('loadThreadFeedback', () => {
  it('só as notas do dono naquele fio', async () => {
    const row = (message_id: string, over: Record<string, unknown>) => ({
      message_id,
      thread_id: 't1',
      account_id: OWNER.accountId,
      user_id: OWNER.userId,
      rating: 1,
      reason: null,
      comment: null,
      ...over,
    });
    const { db } = assistantFakeDb({
      platform_assistant_feedback: [
        row('m1', {}),
        row('m2', { user_id: 'outro' }),
        row('m3', { account_id: 'outra' }),
        row('m4', { thread_id: 't2' }),
      ],
    });
    expect([...(await loadThreadFeedback(db, OWNER, 't1')).keys()]).toEqual([
      'm1',
    ]);
  });
});

describe('parseFeedbackBody: caracteres de controle', () => {
  it('NUL no comentário sai antes de gravar; quebra de linha fica', () => {
    const parsed = parseFeedbackBody({
      rating: 'down',
      comment: `a${String.fromCharCode(0)}b\nc`,
    });
    expect(parsed).toMatchObject({ ok: true, value: { comment: 'ab\nc' } });
  });
});
