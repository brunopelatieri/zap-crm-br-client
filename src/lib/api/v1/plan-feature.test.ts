import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('plan guard must use ctx.supabase, never a new client');
  },
}));

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  featureNotInPlan,
  NON_STRICT_PLAN_FEATURES,
  requirePlanFeature,
  STRICT_PLAN_FEATURES,
  type ApiPlanFeature,
} from './plan-feature';
import { ApiError } from './respond';

function ctxWith(result: { data: unknown; error: unknown }) {
  const rpc = vi.fn().mockResolvedValue(result);
  const ctx = {
    accountId: 'acct-1',
    supabase: { rpc } as unknown as SupabaseClient,
  };
  return { ctx, rpc };
}

afterEach(() => vi.restoreAllMocks());

describe('requirePlanFeature — strict keys (forms_enabled, ai_enabled)', () => {
  it.each(STRICT_PLAN_FEATURES)(
    '%s reads plan_feature_strict through the existing gate',
    async (key) => {
      const { ctx, rpc } = ctxWith({ data: true, error: null });
      await expect(requirePlanFeature(ctx, key)).resolves.toBeUndefined();
      expect(rpc).toHaveBeenCalledWith('plan_feature_strict', {
        p_account_id: 'acct-1',
        p_key: key,
      });
    }
  );

  it.each(STRICT_PLAN_FEATURES)(
    '%s: missing key (strict answers false) → 403 feature_not_in_plan',
    async (key) => {
      const { ctx } = ctxWith({ data: false, error: null });
      await expect(requirePlanFeature(ctx, key)).rejects.toMatchObject({
        code: 'feature_not_in_plan',
        status: 403,
      });
    }
  );

  it.each(STRICT_PLAN_FEATURES)(
    '%s: RPC error fails closed (403, like the panel)',
    async (key) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { ctx } = ctxWith({ data: null, error: { code: '42883' } });
      await expect(requirePlanFeature(ctx, key)).rejects.toMatchObject({
        code: 'feature_not_in_plan',
      });
    }
  );
});

describe('requirePlanFeature — non-strict keys (flows_enabled, broadcasts_enabled)', () => {
  it.each(NON_STRICT_PLAN_FEATURES)(
    '%s reads plan_feature (missing = allowed), never the strict one',
    async (key) => {
      const { ctx, rpc } = ctxWith({ data: true, error: null });
      await expect(requirePlanFeature(ctx, key)).resolves.toBeUndefined();
      expect(rpc).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledWith('plan_feature', {
        p_account_id: 'acct-1',
        p_key: key,
      });
    }
  );

  it.each(NON_STRICT_PLAN_FEATURES)(
    '%s: explicit false blocks with 403 feature_not_in_plan',
    async (key) => {
      const { ctx } = ctxWith({ data: false, error: null });
      const err = await requirePlanFeature(ctx, key).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ApiError);
      expect(err).toMatchObject({ code: 'feature_not_in_plan', status: 403 });
    }
  );

  it.each(NON_STRICT_PLAN_FEATURES)(
    '%s: RPC error is 503 internal, not feature_not_in_plan',
    async (key) => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { ctx } = ctxWith({ data: null, error: { code: '08006' } });
      await expect(requirePlanFeature(ctx, key)).rejects.toMatchObject({
        code: 'internal',
        status: 503,
      });
      expect(JSON.stringify(spy.mock.calls)).not.toContain('acct-1');
    }
  );

  it('an unexpected (non-boolean) answer fails closed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { ctx } = ctxWith({ data: 'true', error: null });
    await expect(
      requirePlanFeature(ctx, 'flows_enabled')
    ).rejects.toMatchObject({ status: 503 });
  });
});

describe('api_v1_enabled is not readable (M-12, Q-7)', () => {
  it('is not in either list', () => {
    const all: string[] = [
      ...STRICT_PLAN_FEATURES,
      ...NON_STRICT_PLAN_FEATURES,
    ];
    expect(all).not.toContain('api_v1_enabled');
  });

  it('a caller that bypasses the type gets an error, never an allow', async () => {
    const { ctx, rpc } = ctxWith({ data: true, error: null });
    await expect(
      requirePlanFeature(ctx, 'api_v1_enabled' as unknown as ApiPlanFeature)
    ).rejects.toThrow(/unsupported key/);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('featureNotInPlan', () => {
  it('has a stable code and an English message', () => {
    const err = featureNotInPlan('broadcasts_enabled');
    expect(err.code).toBe('feature_not_in_plan');
    expect(err.status).toBe(403);
    expect(err.message).toBe(
      "Broadcasts is not included in this account's plan"
    );
  });
});
