// ============================================================
// Public API (v1) — plan quota errors from the database (SPEC 090 §5.2,
// P-5 approved 2026-12-03).
//
// Quotas are decided by the database (triggers such as
// `enforce_contact_quota` 067, `enforce_form_quota` 098, the knowledge
// quota 103), which raise
//
//   QUOTA_EXCEEDED:<metric>:<used>:<limit>
//
// and PostgREST hands that back in `error.message`. Parsing is
// `parseQuotaError` (`src/lib/plans/errors.ts`), the one shared with the
// panel — change the format in one place.
//
// Wire format, the same in EVERY /api/v1 route:
//
//   403 { "error": { "code": "quota_exceeded",
//                    "message": "Plan quota 'forms' reached (10/10)",
//                    "details": { "metric": "forms", "used": 10, "limit": 10 } } }
//
// 403, not the 402/409 the SPEC first proposed: `quota_exceeded` was
// already public contract with 403 (`POST /contacts`, `POST /messages`,
// `POST /ingest/contact`, documented in `docs/public-api.md`), and one
// code must not have two statuses. The panel's form routes keep their
// own 409 `QUOTA_EXCEEDED` (`mapFormsDbError`) — a different, internal
// contract.
//
// The service layer (`src/lib/service/`) raises the same thing as a
// `ServiceError` through `throwIfQuota`, built from the helpers below.
// ============================================================

import { parseQuotaError, type QuotaError } from '@/lib/plans/errors';

import { ApiError } from './respond';

export const QUOTA_EXCEEDED_STATUS = 403;

/** English message of a quota error. */
export function quotaMessage(quota: QuotaError): string {
  return `Plan quota '${quota.metric}' reached (${quota.used}/${quota.limit})`;
}

/** `error.details` of a quota error. */
export function quotaDetails(quota: QuotaError): {
  metric: string;
  used: number;
  limit: number;
} {
  return { metric: quota.metric, used: quota.used, limit: quota.limit };
}

/** 403 `quota_exceeded` with `details { metric, used, limit }`. */
export function quotaExceeded(quota: QuotaError): ApiError {
  return new ApiError(
    'quota_exceeded',
    quotaMessage(quota),
    QUOTA_EXCEEDED_STATUS,
    undefined,
    quotaDetails(quota)
  );
}

/**
 * Translate a database error into `ApiError` 403 `quota_exceeded`, or
 * `null` when it is not a quota error. Accepts anything with a
 * `.message` (PostgrestError, Error) or a raw string.
 *
 *   const { error } = await db.from('forms').insert(row);
 *   if (error) throw quotaExceededFrom(error) ?? new Error('insert failed');
 */
export function quotaExceededFrom(err: unknown): ApiError | null {
  const parsed = parseQuotaError(err);
  return parsed ? quotaExceeded(parsed) : null;
}
