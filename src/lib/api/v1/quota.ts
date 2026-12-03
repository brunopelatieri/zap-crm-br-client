// ============================================================
// Public API (v1) — plan quota errors from the database (SPEC 090 §5.2).
//
// Quotas are decided by the database (triggers such as
// `enforce_contact_quota` 067, `enforce_form_quota` 098, the knowledge
// quota 103), which raise
//
//   QUOTA_EXCEEDED:<metric>:<used>:<limit>
//
// and PostgREST hands that back in `error.message`. The service layer of
// the new routes passes the Supabase error through `quotaExceededFrom`;
// a hit becomes a stable `quota_exceeded` envelope, anything else stays
// the caller's problem (`null`). Parsing is `parseQuotaError`, the one
// shared with the panel — change the format in one place.
//
// Status: 409 Conflict (decided in SPEC 090 F1; §5.2 left "402/409").
//   - 409, not 402: the request is valid, the account's current usage is
//     what conflicts with it. Freeing usage (archiving a form, deleting a
//     contact) fixes it without any payment, plan limits can come from
//     per-account overrides set by the operator, and there is no
//     self-service billing in the API to point a 402 at.
//   - Same status the panel's form routes already use for this trigger.
//   - The legacy routes (`POST /contacts`, `POST /messages`,
//     `POST /ingest/contact`) keep their documented `403 quota_exceeded`:
//     changing them is a contract change, out of this slice.
// The code (`quota_exceeded`) is the same in both, so integrators that
// branch on the code — as the envelope tells them to — handle both.
// ============================================================

import { parseQuotaError, type QuotaError } from '@/lib/plans/errors';

import { ApiError } from './respond';

export const QUOTA_EXCEEDED_STATUS = 409;

/** 409 `quota_exceeded` for a parsed quota error. */
export function quotaExceeded(quota: QuotaError): ApiError {
  return new ApiError(
    'quota_exceeded',
    `Plan quota '${quota.metric}' reached (${quota.used}/${quota.limit})`,
    QUOTA_EXCEEDED_STATUS
  );
}

/**
 * Translate a database error into `ApiError` 409 `quota_exceeded`, or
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
