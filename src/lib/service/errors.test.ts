import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatQuotaError } from '@/lib/plans/errors';
import { quotaExceededFrom } from '@/lib/api/v1/quota';

import {
  badRequestError,
  conflict,
  internalError,
  invalidState,
  isServiceError,
  notConfigured,
  notFound,
  throwIfQuota,
  validationError,
} from './errors';
import { ServiceError } from './types';

afterEach(() => vi.restoreAllMocks());

describe('throwIfQuota', () => {
  it('throws 403 quota_exceeded with details for the trigger message', () => {
    let err: unknown;
    try {
      throwIfQuota({ code: 'P0001', message: 'QUOTA_EXCEEDED:forms:10:10' });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ServiceError);
    expect(err).toMatchObject({
      code: 'quota_exceeded',
      status: 403,
      message: "Plan quota 'forms' reached (10/10)",
      details: { metric: 'forms', used: 10, limit: 10 },
    });
  });

  it('matches the v1 helper exactly (one format for the public API)', () => {
    const raw = formatQuotaError({
      metric: 'contacts',
      used: 1001,
      limit: 1000,
    });
    let err: ServiceError | undefined;
    try {
      throwIfQuota(raw);
    } catch (e) {
      err = e as ServiceError;
    }
    const v1 = quotaExceededFrom(raw)!;
    expect(err?.status).toBe(v1.status);
    expect(err?.message).toBe(v1.message);
    expect(err?.details).toEqual(v1.details);
  });

  it('does nothing for other errors', () => {
    expect(() => throwIfQuota(null)).not.toThrow();
    expect(() =>
      throwIfQuota({ code: '23505', message: 'duplicate key' })
    ).not.toThrow();
  });
});

describe('constructors', () => {
  it('carry stable codes and statuses', () => {
    expect(notFound('Form')).toMatchObject({
      code: 'not_found',
      status: 404,
      message: 'Form not found',
    });
    expect(badRequestError('x')).toMatchObject({
      code: 'bad_request',
      status: 400,
    });
    expect(invalidState('x', { status: 'sent' })).toMatchObject({
      code: 'invalid_state',
      status: 409,
      details: { status: 'sent' },
    });
    expect(conflict('x')).toMatchObject({ code: 'conflict', status: 409 });
    expect(notConfigured('x')).toMatchObject({
      code: 'not_configured',
      status: 409,
    });
  });

  it('validationError puts the issues in details, with the dry-run message', () => {
    const err = validationError([{ path: 'name', message: 'Required' }]);
    expect(err).toMatchObject({
      code: 'validation_failed',
      status: 422,
      message: 'The request has 1 validation error',
      details: { issues: [{ path: 'name', message: 'Required' }] },
    });
  });

  it('internalError keeps the cause off the wire and logs only its code', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = internalError('insert', {
      code: '23505',
      message: 'Key (phone)=(+5511999990001) already exists',
    });
    expect(err).toMatchObject({
      code: 'internal',
      status: 500,
      message: 'Internal server error',
    });
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain('code=23505');
    expect(logged).not.toContain('+5511999990001');
  });

  it('isServiceError tells ServiceError apart', () => {
    expect(isServiceError(notFound('X'))).toBe(true);
    expect(isServiceError(new Error('x'))).toBe(false);
  });
});
