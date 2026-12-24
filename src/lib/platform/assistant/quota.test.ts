import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('o teste deve injetar o db');
  },
}));

import type { RateLimitOptions } from '@/lib/rate-limit';

import { ASSISTANT_RATE_LIMIT } from './limits';

import {
  ASSISTANT_CLAIM_RPC,
  ASSISTANT_USAGE_TABLE,
  DB_CLAIM_OUTCOMES,
  assistantRateLimitKey,
  claimAssistantMessage,
  logAssistantUsage,
  parseClaimRow,
} from './quota';
import { buildTurnTelemetry } from './telemetry';

const INPUT = { accountId: 'acct-a', userId: 'user-1' };
const allow = () => ({ success: true, remaining: 9, reset: 0, limit: 10 });

function rpcDb(result: { data?: unknown; error?: unknown } | Error) {
  const rpc = vi.fn(async () => {
    if (result instanceof Error) throw result;
    return { data: result.data ?? null, error: result.error ?? null };
  });
  return { db: { rpc } as unknown as Pick<SupabaseClient, 'rpc'>, rpc };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('claimAssistantMessage', () => {
  it('limite de taxa: 10/min por USUÁRIO, antes de tocar o banco', async () => {
    const seen: [string, RateLimitOptions][] = [];
    const { db, rpc } = rpcDb({ data: [] });
    const out = await claimAssistantMessage(INPUT, {
      db,
      now: () => 1_000,
      rateLimit: (key, opts) => {
        seen.push([key, opts]);
        return { success: false, remaining: 0, reset: 31_500, limit: 10 };
      },
    });
    expect(seen).toEqual([['platform-assistant:user-1', ASSISTANT_RATE_LIMIT]]);
    expect(ASSISTANT_RATE_LIMIT).toEqual({
      limit: 10,
      windowMs: 60_000,
    });
    expect(out).toMatchObject({
      outcome: 'rate_limited',
      retryAfterSeconds: 31,
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('chama a RPC só com os ids da sessão e devolve o resultado do banco', async () => {
    const { db, rpc } = rpcDb({
      data: [{ outcome: 'ok', used: 3, limit: 200, plan_code: 'pro' }],
    });
    const out = await claimAssistantMessage(INPUT, { db, rateLimit: allow });
    expect(rpc).toHaveBeenCalledWith(ASSISTANT_CLAIM_RPC, {
      p_account_id: 'acct-a',
      p_user_id: 'user-1',
      p_user_daily_limit: 40,
    });
    expect(out).toEqual({
      outcome: 'ok',
      used: 3,
      limit: 200,
      planCode: 'pro',
    });
  });

  it.each(DB_CLAIM_OUTCOMES.filter((o) => o !== 'ok'))(
    'recusa do banco "%s" passa adiante',
    async (outcome) => {
      const { db } = rpcDb({
        data: [{ outcome, used: null, limit: null, plan_code: null }],
      });
      const out = await claimAssistantMessage(INPUT, { db, rateLimit: allow });
      expect(out.outcome).toBe(outcome);
    }
  );

  it('fail-closed: erro da RPC (115 não aplicada) vira error', async () => {
    const { db } = rpcDb({ error: { code: 'PGRST202', message: 'not found' } });
    expect(
      (await claimAssistantMessage(INPUT, { db, rateLimit: allow })).outcome
    ).toBe('error');
  });

  it('fail-closed: exceção vira error, sem lançar', async () => {
    const { db } = rpcDb(new Error('network'));
    expect(
      (await claimAssistantMessage(INPUT, { db, rateLimit: allow })).outcome
    ).toBe('error');
  });

  it('a chave do limite é do usuário, não da conta', () => {
    expect(assistantRateLimitKey('u-9')).toBe('platform-assistant:u-9');
  });
});

describe('parseClaimRow', () => {
  it('qualquer coisa fora do contrato vira error (nunca "liberado")', () => {
    for (const bad of [
      null,
      undefined,
      [],
      [{}],
      [{ outcome: 'OK' }],
      [{ outcome: 'allowed' }],
      'ok',
    ]) {
      expect(parseClaimRow(bad).outcome).toBe('error');
    }
  });

  it('aceita objeto único e normaliza números e plano', () => {
    expect(
      parseClaimRow({
        outcome: 'quota_exceeded',
        used: 50,
        limit: 50,
        plan_code: 7,
      })
    ).toEqual({
      outcome: 'quota_exceeded',
      used: 50,
      limit: 50,
      planCode: null,
    });
    expect(parseClaimRow([{ outcome: 'ok', used: '3' }]).used).toBeNull();
  });

  it('S-2: account_budget_exhausted é resultado do contrato (118), não error', () => {
    expect(
      parseClaimRow([
        {
          outcome: 'account_budget_exhausted',
          used: 0,
          limit: 7,
          plan_code: 'pro',
        },
      ])
    ).toEqual({
      outcome: 'account_budget_exhausted',
      used: 0,
      limit: 7,
      planCode: 'pro',
    });
  });
});

describe('logAssistantUsage', () => {
  function insertDb(error: unknown = null) {
    const insert = vi.fn(async () => ({ error }));
    const from = vi.fn(() => ({ insert }));
    return {
      db: { from } as unknown as Pick<SupabaseClient, 'from'>,
      from,
      insert,
    };
  }
  const base = {
    accountId: 'acct-a',
    userId: 'user-1',
    threadId: 'th-1',
    provider: 'openrouter' as const,
    model: 'm',
  };

  it('grava tokens inteiros e não negativos, e o custo quando houver', async () => {
    const { db, from, insert } = insertDb();
    await logAssistantUsage(db, {
      ...base,
      usage: {
        promptTokens: 10.7,
        completionTokens: -3,
        totalTokens: 8,
        costUsd: 0.002,
      },
      steps: 2,
    });
    expect(from).toHaveBeenCalledWith(ASSISTANT_USAGE_TABLE);
    expect(insert).toHaveBeenCalledWith({
      account_id: 'acct-a',
      user_id: 'user-1',
      thread_id: 'th-1',
      provider: 'openrouter',
      model: 'm',
      prompt_tokens: 10,
      completion_tokens: 0,
      total_tokens: 8,
      cost_usd: 0.002,
      steps: 2,
    });
  });

  it('telemetria recusada pelo banco não perde o consumo', async () => {
    const insert = vi
      .fn()
      .mockResolvedValueOnce({ error: { code: '23514', message: 'check' } })
      .mockResolvedValueOnce({ error: null });
    const db = { from: () => ({ insert }) } as unknown as Pick<
      SupabaseClient,
      'from'
    >;
    const telemetry = buildTurnTelemetry({
      outcome: 'provider_failed',
      hits: [],
      toolCalls: [],
      latencyMs: 5,
      streamed: false,
    });
    const usage = { promptTokens: 1, completionTokens: 2, totalTokens: 3 };
    await logAssistantUsage(db, { ...base, usage, telemetry });
    expect(insert).toHaveBeenCalledTimes(2);
    expect(insert.mock.calls[0][0]).toMatchObject({
      outcome: 'provider_failed',
    });
    expect(insert.mock.calls[1][0]).toMatchObject({ total_tokens: 3 });
    expect(insert.mock.calls[1][0]).not.toHaveProperty('outcome');

    // Falha de rede ou de permissão não é culpa da telemetria: sem repetir.
    const other = insertDb({ code: '42501', message: 'x' });
    await logAssistantUsage(other.db, { ...base, usage, telemetry });
    expect(other.insert).toHaveBeenCalledTimes(1);
  });

  it('sem uso não grava; erro de insert é logado e não lança', async () => {
    const a = insertDb();
    await logAssistantUsage(a.db, { ...base, usage: null });
    expect(a.from).not.toHaveBeenCalled();

    const b = insertDb({ code: '42501', message: 'denied' });
    await expect(
      logAssistantUsage(b.db, {
        ...base,
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      })
    ).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });
});

describe('valores ratificados da F0 (2026-12-09)', () => {
  it('10/min em memória e 40/dia no banco, ajustável por dependência', async () => {
    expect(ASSISTANT_RATE_LIMIT).toEqual({ limit: 10, windowMs: 60_000 });
    const { db, rpc } = rpcDb({
      data: [
        { outcome: 'user_daily_limit', used: 7, limit: 7, plan_code: 'pro' },
      ],
    });
    const out = await claimAssistantMessage(INPUT, {
      db,
      rateLimit: allow,
      userDailyLimit: 7,
    });
    expect(rpc).toHaveBeenCalledWith(
      ASSISTANT_CLAIM_RPC,
      expect.objectContaining({ p_user_daily_limit: 7 })
    );
    expect(out).toMatchObject({
      outcome: 'user_daily_limit',
      used: 7,
      limit: 7,
    });
  });
});
