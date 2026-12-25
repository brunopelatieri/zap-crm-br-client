import { describe, expect, it } from 'vitest';

import { consoleAdminCtx } from './context';
import { parseReviewInput, setMessageReview } from './review-service';
import { makeFakeDb, type Responder } from './test-support';

const OWNER = { email: 'dono@zap.com', userId: 'u1' };
const THREAD = '22222222-2222-4222-8222-222222222222';
const MESSAGE = '33333333-3333-4333-8333-333333333333';

const run = (
  responder: Responder,
  input: Parameters<typeof setMessageReview>[1]['input'],
  ids = { threadId: THREAD, messageId: MESSAGE }
) => {
  const fake = makeFakeDb(responder);
  return setMessageReview(consoleAdminCtx(fake.db, OWNER), {
    ...ids,
    input,
  }).then((result) => ({ result, fake }));
};

const found: Responder = (op) =>
  op.table === 'platform_assistant_messages'
    ? { data: { id: MESSAGE } }
    : { data: null };

describe('parseReviewInput', () => {
  it('aceita marca, resposta ideal aparada e retirada', () => {
    expect(
      parseReviewInput({ verdict: 'approved', ideal_answer: '  certa  ' })
    ).toEqual({
      ok: true,
      data: { verdict: 'approved', idealAnswer: 'certa' },
    });
    expect(parseReviewInput({ verdict: null })).toEqual({
      ok: true,
      data: { verdict: null, idealAnswer: null },
    });
  });

  it('recusa veredito fora da lista, ideal sem marca, grande demais e campo extra', () => {
    for (const body of [
      undefined,
      {},
      { verdict: 'ok' },
      { verdict: null, ideal_answer: 'x' },
      { verdict: 'approved', ideal_answer: 'x'.repeat(8001) },
      { verdict: 'approved', reviewed_by: 'outro' },
    ]) {
      expect(parseReviewInput(body)).toMatchObject({ ok: false, status: 400 });
    }
  });
});

describe('setMessageReview', () => {
  it('só resposta do assistente daquela conversa', async () => {
    const { result, fake } = await run(found, {
      verdict: 'approved',
      idealAnswer: null,
    });
    expect(result.ok).toBe(true);
    expect(fake.ops[0].filters).toEqual(
      expect.arrayContaining([
        ['id', 'eq', MESSAGE],
        ['thread_id', 'eq', THREAD],
        ['role', 'eq', 'assistant'],
      ])
    );
  });

  it('grava com o ator e audita sem texto', async () => {
    const { fake } = await run(found, {
      verdict: 'approved',
      idealAnswer: 'resposta ideal secreta',
    });
    expect(fake.writes()[0]).toMatchObject({
      table: 'platform_assistant_reviews',
      op: 'upsert',
      payload: {
        message_id: MESSAGE,
        verdict: 'approved',
        reviewed_by: 'console:dono@zap.com',
      },
    });
    expect(fake.audits()[0]).toMatchObject({
      action: 'assistant.review',
      payload: { threadId: THREAD, messageId: MESSAGE, verdict: 'approved' },
    });
    expect(JSON.stringify(fake.audits())).not.toContain('secreta');
  });

  it('null retira a marca', async () => {
    const { result, fake } = await run(found, {
      verdict: null,
      idealAnswer: null,
    });
    expect(result).toMatchObject({ ok: true, data: { review: null } });
    expect(fake.writes()[0]).toMatchObject({
      table: 'platform_assistant_reviews',
      op: 'delete',
    });
  });

  it('mensagem inexistente, id inválido ou apagada no meio: 404', async () => {
    const input = { verdict: 'rejected' as const, idealAnswer: null };
    expect((await run(() => ({ data: null }), input)).result).toMatchObject({
      status: 404,
    });
    const bad = await run(found, input, {
      threadId: 'x',
      messageId: MESSAGE,
    });
    expect(bad.result).toMatchObject({ status: 404 });
    expect(bad.fake.ops).toEqual([]);
    const gone = await run(
      (op) => (op.op === 'upsert' ? { error: { code: '23503' } } : found(op)),
      input
    );
    expect(gone.result).toMatchObject({ status: 404 });
    expect(gone.fake.audits()).toEqual([]);
  });
});

describe('parseReviewInput: caracteres de controle', () => {
  it('NUL na resposta ideal sai antes de gravar', () => {
    const parsed = parseReviewInput({
      verdict: 'approved',
      ideal_answer: `a${String.fromCharCode(0)}b`,
    });
    expect(parsed).toMatchObject({ ok: true, data: { idealAnswer: 'ab' } });
  });
});
