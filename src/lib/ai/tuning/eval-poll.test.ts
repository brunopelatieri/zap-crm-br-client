import { describe, expect, it } from 'vitest';
import { RATE_LIMITS } from '@/lib/rate-limit';
import { EVAL_POLL_MS, EVAL_POLL_REQUESTS_PER_TICK } from './eval-poll';

describe('evaluation panel polling', () => {
  it('leaves half of the ai-eval-runs bucket to the admin clicks', () => {
    const perMinute = (60_000 / EVAL_POLL_MS) * EVAL_POLL_REQUESTS_PER_TICK;
    // The bucket is `RATE_LIMITS.adminAction` (tuningGuard default), per user.
    expect(RATE_LIMITS.adminAction.windowMs).toBe(60_000);
    expect(perMinute).toBeLessThanOrEqual(RATE_LIMITS.adminAction.limit / 2);
  });

  it('polls every 12 seconds', () => {
    expect(EVAL_POLL_MS).toBe(12_000);
  });
});
