import { describe, expect, it, vi } from 'vitest';
import { NextResponse } from 'next/server';

import {
  dryRunResponse,
  isDryRun,
  runWrite,
  validationFailed,
  type Validation,
} from './dry-run';
import { ApiError } from './respond';

const req = (query = '') =>
  new Request(`https://crm.example.com/api/v1/automations${query}`, {
    method: 'POST',
  });

const valid: Validation<{ name: string }> = { ok: true, value: { name: 'A' } };
const invalid: Validation<{ name: string }> = {
  ok: false,
  issues: [{ path: 'steps[0].type', message: 'Unknown step type' }],
};

describe('isDryRun', () => {
  it('absent → false', () => expect(isDryRun(req())).toBe(false));

  it.each(['true', '1', 'TRUE', ' True '])('%s → true', (v) =>
    expect(isDryRun(req(`?dry_run=${encodeURIComponent(v)}`))).toBe(true)
  );

  it.each(['false', '0'])('%s → false', (v) =>
    expect(isDryRun(req(`?dry_run=${v}`))).toBe(false)
  );

  it.each(['yes', '', 'tru', 'on'])(
    "'%s' is a 400, never a silent real write",
    (v) => {
      let err: unknown;
      try {
        isDryRun(req(`?dry_run=${v}`));
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(ApiError);
      expect(err).toMatchObject({ code: 'bad_request', status: 400 });
    }
  );
});

describe('dryRunResponse', () => {
  it('valid → 200 with would_write and no errors', async () => {
    const res = dryRunResponse(valid);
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

  it('invalid → still 200, valid false, issues listed', async () => {
    const res = dryRunResponse(invalid);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: {
        dry_run: true,
        valid: false,
        would_write: null,
        issues: [{ path: 'steps[0].type', message: 'Unknown step type' }],
      },
    });
  });

  it('preview shapes would_write', async () => {
    const res = dryRunResponse(valid, (v) => ({ ...v, is_active: false }));
    expect((await res.json()).data.would_write).toEqual({
      name: 'A',
      is_active: false,
    });
  });
});

describe('validationFailed', () => {
  it('422 validation_failed with details on the standard envelope', async () => {
    const res = validationFailed([
      { path: 'a', message: 'x' },
      { path: 'b', message: 'y' },
    ]);
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: {
        code: 'validation_failed',
        message: 'The request has 2 validation errors',
        details: {
          issues: [
            { path: 'a', message: 'x' },
            { path: 'b', message: 'y' },
          ],
        },
      },
    });
  });
});

describe('runWrite', () => {
  it('dry run never calls write, valid or not', async () => {
    const write = vi.fn();
    expect((await runWrite(req('?dry_run=true'), valid, write)).status).toBe(
      200
    );
    expect((await runWrite(req('?dry_run=true'), invalid, write)).status).toBe(
      200
    );
    expect(write).not.toHaveBeenCalled();
  });

  it('real + invalid → 422, write not called', async () => {
    const write = vi.fn();
    const res = await runWrite(req(), invalid, write);
    expect(res.status).toBe(422);
    expect(write).not.toHaveBeenCalled();
  });

  it('real + valid → write(value)', async () => {
    const write = vi.fn(async (v: { name: string }) =>
      NextResponse.json({ data: { id: 'x', ...v } }, { status: 201 })
    );
    const res = await runWrite(req('?dry_run=false'), valid, write);
    expect(write).toHaveBeenCalledWith({ name: 'A' });
    expect(res.status).toBe(201);
  });

  it('malformed dry_run throws before anything else', async () => {
    const write = vi.fn();
    await expect(
      runWrite(req('?dry_run=maybe'), valid, write)
    ).rejects.toMatchObject({ status: 400 });
    expect(write).not.toHaveBeenCalled();
  });
});
