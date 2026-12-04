import { describe, expect, it } from 'vitest';

import { formatQuotaError } from '@/lib/plans/errors';

import {
  QUOTA_EXCEEDED_STATUS,
  quotaExceeded,
  quotaExceededFrom,
} from './quota';
import { ApiError, toApiErrorResponse } from './respond';

describe('quotaExceededFrom', () => {
  it('translates the trigger message carried by a PostgrestError', () => {
    const err = quotaExceededFrom({
      code: 'P0001',
      message: 'QUOTA_EXCEEDED:forms:10:10',
      details: null,
      hint: null,
    });
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      code: 'quota_exceeded',
      status: 403,
      message: "Plan quota 'forms' reached (10/10)",
      details: { metric: 'forms', used: 10, limit: 10 },
    });
  });

  it('accepts an Error and a raw string', () => {
    expect(
      quotaExceededFrom(new Error('QUOTA_EXCEEDED:knowledge_documents:51:50'))
    ).toMatchObject({ status: QUOTA_EXCEEDED_STATUS });
    expect(
      quotaExceededFrom('QUOTA_EXCEEDED:contacts:1001:1000')
    ).toMatchObject({ code: 'quota_exceeded' });
  });

  it('round-trips the shared format (one parser for panel and API)', () => {
    const msg = formatQuotaError({
      metric: 'channels_whatsapp_qr',
      used: 3,
      limit: 2,
    });
    expect(quotaExceededFrom(msg)?.message).toBe(
      "Plan quota 'channels_whatsapp_qr' reached (3/2)"
    );
  });

  it('returns null for anything that is not a quota error', () => {
    expect(quotaExceededFrom(null)).toBeNull();
    expect(quotaExceededFrom(undefined)).toBeNull();
    expect(
      quotaExceededFrom({ code: '23505', message: 'duplicate key' })
    ).toBeNull();
    expect(quotaExceededFrom('QUOTA_EXCEEDED:forms')).toBeNull();
  });

  it('is 403, the status quota_exceeded already has in the public API (P-5)', () => {
    expect(QUOTA_EXCEEDED_STATUS).toBe(403);
  });

  it('maps to the standard envelope with details', async () => {
    const res = toApiErrorResponse(
      quotaExceeded({ metric: 'forms', used: 5, limit: 5 })
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: {
        code: 'quota_exceeded',
        message: "Plan quota 'forms' reached (5/5)",
        details: { metric: 'forms', used: 5, limit: 5 },
      },
    });
  });
});
