import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: string[] = [];

const requirePlanFeature = vi.fn(async (_k: unknown, f: string) => {
  calls.push(`plan:${f}`);
});
vi.mock('./plan-feature', () => ({
  requirePlanFeature: (k: unknown, f: string) => requirePlanFeature(k, f),
}));

const requireConfigWriteBudget = vi.fn(() => {
  calls.push('config');
});
vi.mock('./config-write-limit', () => ({
  requireConfigWriteBudget: () => requireConfigWriteBudget(),
}));

import { requirePlanThenBudget } from './guards';
import { ApiError } from './respond';

const KEY = { keyId: 'k1', accountId: 'acc', supabase: {} as never };

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
});

describe('requirePlanThenBudget (SPEC 090 Q-19)', () => {
  it('plan, then the config budget, then the route bucket', async () => {
    await requirePlanThenBudget(KEY, {
      feature: 'forms_enabled',
      config: true,
      budget: () => calls.push('launch'),
    });
    expect(calls).toEqual(['plan:forms_enabled', 'config', 'launch']);
  });

  it('a plan refusal spends no budget at all', async () => {
    requirePlanFeature.mockRejectedValueOnce(
      new ApiError('feature_not_in_plan', 'Not in plan', 403)
    );
    const budget = vi.fn();
    await expect(
      requirePlanThenBudget(KEY, {
        feature: 'broadcasts_enabled',
        config: true,
        budget,
      })
    ).rejects.toMatchObject({ code: 'feature_not_in_plan' });
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
    expect(budget).not.toHaveBeenCalled();
  });

  it('no feature: budgets only; no config: the config bucket is untouched', async () => {
    await requirePlanThenBudget(KEY, { config: true });
    await requirePlanThenBudget(KEY, { feature: 'flows_enabled' });
    expect(calls).toEqual(['config', 'plan:flows_enabled']);
  });
});
