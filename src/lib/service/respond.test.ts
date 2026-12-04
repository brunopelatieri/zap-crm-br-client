import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account';
import { ApiError } from '@/lib/api/v1/respond';

import { notFound, throwIfQuota, validationError } from './errors';
import { respondV1Write, toApiV1Response, toInternalResponse } from './respond';
import { ServiceError, type WriteOutcome } from './types';

afterEach(() => vi.restoreAllMocks());

function quotaError(): ServiceError {
  try {
    throwIfQuota('QUOTA_EXCEEDED:forms:3:3');
  } catch (e) {
    return e as ServiceError;
  }
  throw new Error('expected a quota error');
}

describe('toApiV1Response', () => {
  it('ServiceError → envelope with details', async () => {
    const res = toApiV1Response(quotaError());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: {
        code: 'quota_exceeded',
        message: "Plan quota 'forms' reached (3/3)",
        details: { metric: 'forms', used: 3, limit: 3 },
      },
    });
  });

  it('ServiceError without details → no details key', async () => {
    const res = toApiV1Response(notFound('Form'));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'Form not found' },
    });
  });

  it('domain codes outside the union pass through', async () => {
    const res = toApiV1Response(
      new ServiceError('outside_send_window', 'Outside window', 409, {
        suggested_at: '2026-12-04T09:00:00-03:00',
      })
    );
    expect(await res.json()).toEqual({
      error: {
        code: 'outside_send_window',
        message: 'Outside window',
        details: { suggested_at: '2026-12-04T09:00:00-03:00' },
      },
    });
  });

  it('ApiError keeps its headers; unknown errors are a generic 500', async () => {
    const rl = toApiV1Response(
      new ApiError('rate_limited', 'slow down', 429, { 'Retry-After': '3' })
    );
    expect(rl.status).toBe(429);
    expect(rl.headers.get('Retry-After')).toBe('3');

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = toApiV1Response(
      new Error('relation "secret_table" does not exist')
    );
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret_table');
  });
});

describe('respondV1Write (dry-run format of dry-run.ts)', () => {
  const written: WriteOutcome<{ id: string }, { name: string }> = {
    dryRun: false,
    value: { id: 'w-1' },
  };

  it('real write → { data } with the given status', async () => {
    const res = await respondV1Write({ dryRun: false }, async () => written, {
      status: 201,
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ data: { id: 'w-1' } });
  });

  it('dry run, valid → 200 would_write', async () => {
    const res = await respondV1Write({ dryRun: true }, async () => ({
      dryRun: true as const,
      wouldWrite: { name: 'A' },
    }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: {
        dry_run: true,
        valid: true,
        would_write: { name: 'A' },
        issues: [],
      },
    });
  });

  it('dry run, validation_failed → 200 valid:false with the issues', async () => {
    const issues = [{ path: 'steps[0].type', message: 'Unknown step type' }];
    const res = await respondV1Write({ dryRun: true }, async () => {
      throw validationError(issues);
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: { dry_run: true, valid: false, would_write: null, issues },
    });
  });

  it('real run, validation_failed → 422 with details.issues', async () => {
    const issues = [{ path: 'name', message: 'Required' }];
    const res = await respondV1Write({ dryRun: false }, async () => {
      throw validationError(issues);
    });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: {
        code: 'validation_failed',
        message: 'The request has 1 validation error',
        details: { issues },
      },
    });
  });

  it('a service that wrote during a dry run is logged, and the answer says it wrote', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await respondV1Write({ dryRun: true }, async () => written, {
      status: 201,
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ data: { id: 'w-1' } });
    expect(JSON.stringify(spy.mock.calls)).toContain('commitWrite');
  });

  it('dry run, other errors (404, quota) are still errors', async () => {
    const res = await respondV1Write({ dryRun: true }, async () => {
      throw notFound('Automation');
    });
    expect(res.status).toBe(404);
  });
});

describe('toInternalResponse', () => {
  it('default: { error: message, code, ...details } with the status', async () => {
    const res = toInternalResponse(quotaError());
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "Plan quota 'forms' reached (3/3)",
      code: 'quota_exceeded',
      metric: 'forms',
      used: 3,
      limit: 3,
    });
  });

  it('details never override error/code', async () => {
    const res = toInternalResponse(
      new ServiceError('conflict', 'Slug taken', 409, { error: 'x', code: 'y' })
    );
    expect(await res.json()).toEqual({ error: 'Slug taken', code: 'conflict' });
  });

  it('map keeps a route contract (forms: quota is 409 QUOTA_EXCEEDED)', async () => {
    const formsMap = (err: ServiceError) =>
      err.code === 'quota_exceeded'
        ? NextResponse.json(
            { error: 'QUOTA_EXCEEDED', ...err.details },
            { status: 409 }
          )
        : null;
    const res = toInternalResponse(quotaError(), formsMap);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'QUOTA_EXCEEDED',
      metric: 'forms',
      used: 3,
      limit: 3,
    });
    // Unmapped codes fall back to the default.
    expect(
      (await toInternalResponse(notFound('Form'), formsMap).json()).code
    ).toBe('not_found');
  });

  it('auth errors keep the existing toErrorResponse JSON; unknown → 500', async () => {
    const u = toInternalResponse(new UnauthorizedError());
    expect(u.status).toBe(401);
    expect(await u.json()).toEqual({ error: 'Unauthorized' });
    const f = toInternalResponse(new ForbiddenError('FEATURE_NOT_IN_PLAN'));
    expect(f.status).toBe(403);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = toInternalResponse(new Error('boom'));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal server error' });
  });
});
