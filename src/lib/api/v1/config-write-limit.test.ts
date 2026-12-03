import { afterEach, describe, expect, it } from 'vitest';

import { __resetRateLimitForTests, RATE_LIMITS } from '@/lib/rate-limit';

import { requireConfigWriteBudget } from './config-write-limit';
import { ApiError } from './respond';

afterEach(() => __resetRateLimitForTests());

describe('RATE_LIMITS.publicApiConfig (M-18)', () => {
  it('is tighter than publicApi, on the same window', () => {
    expect(RATE_LIMITS.publicApiConfig.limit).toBeLessThan(
      RATE_LIMITS.publicApi.limit
    );
    expect(RATE_LIMITS.publicApiConfig.windowMs).toBe(
      RATE_LIMITS.publicApi.windowMs
    );
  });
});

describe('requireConfigWriteBudget', () => {
  it('allows the budget, then 429 rate_limited with Retry-After', () => {
    const ctx = { keyId: 'key-1' };
    for (let i = 0; i < RATE_LIMITS.publicApiConfig.limit; i++) {
      expect(() => requireConfigWriteBudget(ctx)).not.toThrow();
    }
    let err: unknown;
    try {
      requireConfigWriteBudget(ctx);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ code: 'rate_limited', status: 429 });
    expect((err as ApiError).headers?.['Retry-After']).toBeDefined();
  });

  it('is per API key', () => {
    for (let i = 0; i < RATE_LIMITS.publicApiConfig.limit; i++) {
      requireConfigWriteBudget({ keyId: 'key-a' });
    }
    expect(() => requireConfigWriteBudget({ keyId: 'key-b' })).not.toThrow();
  });
});
