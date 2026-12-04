// ============================================================
// Public API (v1) — `?dry_run=true` (SPEC 090 §4.8, M-5).
//
// Every POST / PUT / PATCH of form, automation, flow and broadcast
// accepts `?dry_run=true`: validate, return what would be written and the
// validation errors, write nothing. The route does:
//
//   const validation = validateAutomation(body);        // → Validation<T>
//   return runWrite(request, validation, async (value) => {
//     const row = await service.create(ctx, value);
//     return ok(row, 201);
//   });
//
// Wire format (decided in SPEC 090 F1):
//
//   dry run          200 { "data": { "dry_run": true, "valid": true,
//                                    "would_write": {…}, "issues": [] } }
//                    200 { "data": { "dry_run": true, "valid": false,
//                                    "would_write": null, "issues": [ {path, message} ] } }
//   real, invalid    422 { "error": { "code": "validation_failed", "message": "…",
//                                     "details": { "issues": [ {path, message} ] } } }
//   real, valid      whatever `write` returns
//
// A dry run answers 200 even when the definition is invalid: the request
// (validate this) succeeded, and an assistant iterating on a definition
// reads `valid`/`issues` without treating the answer as a failure.
// `details` is always an object on the error envelope (`{ issues }` here,
// `{ metric, used, limit }` for quota); the issue shape is the same in
// the dry run and in the 422.
//
// Routes built on the service layer (`src/lib/service/`) don't call
// `runWrite`: the service validates and raises `validation_failed`, and
// `respondV1Write` there turns it into these same two answers.
//
// `dry_run` takes only `true`/`1`/`false`/`0`. Any other value is a 400:
// a typo such as `dry_run=yes` must never fall through to a real write.
//
// A dry run never claims an `Idempotency-Key` (see idempotency.ts).
// ============================================================

import type { NextResponse } from 'next/server';

import { badRequest, fail, ok } from './respond';

/** One validation problem. `path` is a dotted/indexed pointer into the
 *  request body (`steps[2].config.template_id`), `''` for the root. */
export interface ValidationIssue {
  path: string;
  message: string;
  /** Optional machine code of the issue (`unknown_step_type`…). */
  code?: string;
}

export type Validation<T> =
  { ok: true; value: T } | { ok: false; issues: ValidationIssue[] };

/** Body of `data` in a dry-run answer. */
export interface DryRunResult<P> {
  dry_run: true;
  valid: boolean;
  would_write: P | null;
  issues: ValidationIssue[];
}

/**
 * Reads `?dry_run=`. Absent → false. Throws `ApiError` 400 on any value
 * other than `true`/`1`/`false`/`0` (case-insensitive).
 */
export function isDryRun(request: Request): boolean {
  const raw = new URL(request.url).searchParams.get('dry_run');
  if (raw === null) return false;
  const value = raw.trim().toLowerCase();
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  throw badRequest("Query parameter 'dry_run' must be 'true' or 'false'");
}

/** English message of a `validation_failed` with `count` issues. */
export function validationMessage(count: number): string {
  return count === 1
    ? 'The request has 1 validation error'
    : `The request has ${count} validation errors`;
}

/** 422 `validation_failed` with `details: { issues }`. */
export function validationFailed(issues: ValidationIssue[]): NextResponse {
  return fail(
    'validation_failed',
    validationMessage(issues.length),
    422,
    undefined,
    { issues }
  );
}

/** 200 dry-run answer. `preview` shapes what is shown as `would_write`
 *  (default: the validated value itself). */
export function dryRunResponse<T, P = T>(
  validation: Validation<T>,
  preview?: (value: T) => P
): NextResponse {
  const result: DryRunResult<P | T> = validation.ok
    ? {
        dry_run: true,
        valid: true,
        would_write: preview ? preview(validation.value) : validation.value,
        issues: [],
      }
    : {
        dry_run: true,
        valid: false,
        would_write: null,
        issues: validation.issues,
      };
  return ok(result);
}

/**
 * The one entry point for a config write. Dry run → `dryRunResponse`
 * (and `write` is never called); invalid → 422; valid → `write(value)`.
 * Throws `ApiError` 400 on a malformed `dry_run`.
 */
export async function runWrite<T, P = T>(
  request: Request,
  validation: Validation<T>,
  write: (value: T) => Promise<NextResponse>,
  options: { preview?: (value: T) => P } = {}
): Promise<NextResponse> {
  if (isDryRun(request)) return dryRunResponse(validation, options.preview);
  if (!validation.ok) return validationFailed(validation.issues);
  return write(validation.value);
}
