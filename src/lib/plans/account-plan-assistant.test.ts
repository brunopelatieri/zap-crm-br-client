/**
 * Barra de uso do assistente da plataforma na tela "Plano e uso"
 * (SPEC 091 A-5, A-18). Só aparece quando o plano efetivo inclui o recurso
 * E o assistente está configurado e ligado; com o recurso desligado,
 * nenhuma conta vê a linha. A quota vale em modo estrito (a 115 ignora
 * `quotas_enforced`), então a barra mostra o teto mesmo com o interruptor
 * global desligado.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const h = vi.hoisted(() => ({ available: vi.fn() }));
vi.mock('@/lib/platform/assistant/config', () => ({
  isPlatformAssistantAvailable: h.available,
}));

import { assistantMessagesMetricKey } from '@/lib/platform/assistant/plan';

import { getAccountPlan } from './account-plan';

function makeDb(opts: {
  features?: Record<string, unknown>;
  limits?: Record<string, unknown>;
  overrides?: Record<string, unknown>;
  quotasEnforced?: boolean;
  assistantUsed?: number;
}) {
  const counterQueries: [string, unknown][][] = [];
  function builder(table: string) {
    const filters: [string, unknown][] = [];
    const value = () => {
      switch (table) {
        case 'platform_settings':
          return {
            data: { quotas_enforced: opts.quotasEnforced ?? true },
            error: null,
          };
        case 'account_plans':
          return {
            data: {
              account_id: 'acct-1',
              plan_id: 'plan-1',
              status: 'active',
              limit_overrides: opts.overrides ?? {},
              billing_cycle: 'monthly',
            },
            error: null,
          };
        case 'plans':
          return {
            data: {
              id: 'plan-1',
              code: 'pro',
              name: 'Pro',
              description: null,
              price_cents: 0,
              currency: 'BRL',
              billing_period: 'monthly',
              limits: opts.limits ?? {},
              features: opts.features ?? {},
              is_public: true,
              is_active: true,
              sort_order: 1,
            },
            error: null,
          };
        case 'account_usage_counters': {
          counterQueries.push(filters);
          if (filters.some(([k]) => k === 'in:metric')) {
            return { data: [], error: null };
          }
          const metric = filters.find(([k]) => k === 'metric')?.[1];
          const isAssistant = String(metric).startsWith('assistant_messages:');
          return {
            data: { value: isAssistant ? (opts.assistantUsed ?? 0) : 0 },
            error: null,
          };
        }
        case 'profiles':
          return { data: [{ account_role: 'owner' }], error: null };
        case 'channels':
          return { data: null, error: null, count: 0 };
        default:
          return { data: null, error: null };
      }
    };
    const chain: Record<string, unknown> = {
      select: () => chain,
      eq: (k: string, v: unknown) => (filters.push([k, v]), chain),
      neq: (k: string, v: unknown) => (filters.push([`neq:${k}`, v]), chain),
      in: (k: string, v: unknown) => (filters.push([`in:${k}`, v]), chain),
      maybeSingle: () => Promise.resolve(value()),
      then: (f: (v: unknown) => unknown, r?: (e: unknown) => unknown) =>
        Promise.resolve(value()).then(f, r),
    };
    return chain;
  }
  return {
    client: { from: builder } as unknown as SupabaseClient,
    counterQueries,
  };
}

const bucketOf = (s: Awaited<ReturnType<typeof getAccountPlan>>) =>
  s.usage.buckets.find((b) => b.key === 'assistant_messages_month');

beforeEach(() => {
  h.available.mockReset();
});

describe('barra do assistente (SPEC 091 A-18)', () => {
  it('plano sem o recurso: sem barra, e nem pergunta pela config', async () => {
    h.available.mockResolvedValue(true);
    const { client, counterQueries } = makeDb({
      limits: { assistant_messages_month: 100 },
    });
    expect(bucketOf(await getAccountPlan('acct-1', client))).toBeUndefined();
    expect(h.available).not.toHaveBeenCalled();
    // O contador do assistente não é lido quando a barra não aparece.
    for (const f of counterQueries) {
      expect(JSON.stringify(f)).not.toContain('assistant_messages:');
    }
  });

  it('plano com o recurso mas assistente desligado: sem barra', async () => {
    h.available.mockResolvedValue(false);
    const { client } = makeDb({
      features: { platform_assistant_enabled: true },
      limits: { assistant_messages_month: 100 },
    });
    expect(bucketOf(await getAccountPlan('acct-1', client))).toBeUndefined();
    expect(h.available).toHaveBeenCalledTimes(1);
  });

  it('plano com o recurso e assistente ligado: barra com o uso do mês', async () => {
    h.available.mockResolvedValue(true);
    const { client, counterQueries } = makeDb({
      features: { platform_assistant_enabled: true },
      limits: { assistant_messages_month: 100 },
      assistantUsed: 42,
    });
    expect(bucketOf(await getAccountPlan('acct-1', client))).toMatchObject({
      used: 42,
      limit: 100,
    });
    expect(counterQueries).toContainEqual([
      ['account_id', 'acct-1'],
      ['metric', assistantMessagesMetricKey(new Date())],
    ]);
  });

  it('a exceção da conta liga o recurso e vence o teto do plano', async () => {
    h.available.mockResolvedValue(true);
    const { client } = makeDb({
      overrides: {
        platform_assistant_enabled: true,
        assistant_messages_month: 500,
      },
      limits: { assistant_messages_month: 100 },
    });
    expect(bucketOf(await getAccountPlan('acct-1', client))?.limit).toBe(500);
  });

  it('quota estrita: com quotas_enforced desligado a barra mantém o teto', async () => {
    h.available.mockResolvedValue(true);
    const { client } = makeDb({
      quotasEnforced: false,
      features: { platform_assistant_enabled: true },
      limits: { assistant_messages_month: 100, contacts: 10 },
    });
    const snap = await getAccountPlan('acct-1', client);
    expect(bucketOf(snap)?.limit).toBe(100);
    // As demais quotas continuam ilimitadas com o interruptor desligado.
    expect(
      snap.usage.buckets.find((b) => b.key === 'contacts')?.limit
    ).toBeNull();
  });

  it('plano com o recurso e SEM a quota: teto 0, não ilimitado (F0)', async () => {
    h.available.mockResolvedValue(true);
    const { client } = makeDb({
      features: { platform_assistant_enabled: true },
      limits: {},
    });
    expect(bucketOf(await getAccountPlan('acct-1', client))).toMatchObject({
      used: 0,
      limit: 0,
    });
  });
});
