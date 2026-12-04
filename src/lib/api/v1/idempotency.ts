// ============================================================
// Public API (v1) — `Idempotency-Key` (SPEC 090 §4.8, M-11, migration 109).
//
// Optional header on every POST that creates a resource and on
// `POST /api/v1/broadcasts`, `…/{id}/send` and `…/{id}/schedule`. Scope:
// the API key. Validity: 24 h. A route wraps its write:
//
//   const ctx = await requireApiKey(request, 'forms:write');
//   await requirePlanThenBudget(ctx, { feature: 'forms_enabled', config: true });
//   const body = await readJsonBody(request);
//   return withIdempotency(ctx, request, body, () =>
//     runWrite(request, validateForm(body), (v) => createForm(ctx, v))
//   );
//
// Guards that can fail without writing (auth, scope, budget, plan, body
// parsing) go BEFORE `withIdempotency`, so their failures never touch a
// key. Not wired into any route in F1: each resource phase adopts it
// (the current `POST /broadcasts` in F7), since it changes the contract.
//
// Semantics (decided in SPEC 090 F1)
//
//   no header                 → runs the handler, nothing recorded
//   `?dry_run=true`           → runs the handler, nothing recorded (a dry
//                               run writes nothing, so there is nothing to
//                               deduplicate, and a later real call with the
//                               same key must not look like a reuse)
//   first call               → claims the key, runs the handler
//   same key + same request, finished
//                             → the recorded status and body, handler NOT
//                               run, header `Idempotent-Replayed: true`
//   same key + same request, still running
//                             → 409 `idempotency_key_in_progress` with
//                               `Retry-After: 1` (the handler is not run a
//                               second time; retry until it finishes)
//   same key + different request (method, path, query or body)
//                             → 422 `idempotency_key_reused`
//
// What is recorded. The handler's response (a thrown error is first turned
// into the standard envelope by `toApiErrorResponse`):
//   2xx/3xx → recorded, replayed for 24 h.
//   4xx     → NOT recorded, the key is released. The new routes answer 4xx
//             only when nothing was written (validation, quota, not found,
//             conflict), so the client may fix the cause and retry with the
//             same key. A handler that writes and then answers 4xx breaks
//             this contract — don't.
//   503     → NOT recorded either: in this API a 503 means a guard could
//             not decide (plan read, key store) before any write, and its
//             message says "try again later" — replaying it would make that
//             impossible with the same key.
//   other 5xx → recorded. The outcome is unknown (the write may have
//             happened), so a retry with the same key replays the error
//             instead of risking a second broadcast; to try again for
//             real, the client sends a new key. Same choice as Stripe.
//             A failed re-read after a successful write never lands
//             here: it is best effort and falls back to `{ id }` with
//             the success status (`readAfterWrite`, SPEC 090 Q-22), so
//             a 5xx recorded here means "outcome unknown" (nothing, or a
//             partial write).
//
// A claim is held for `leaseSeconds` (default 300). If the process dies
// mid-request, a retry after that takes the key over; the old claim token
// stops working, so a late finisher can't overwrite the new outcome.
//
// Fail-closed: if the key store is unreachable, a request that carries an
// `Idempotency-Key` is refused (503) rather than run unprotected.
// ============================================================

import { createHash } from 'node:crypto';

import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { ApiKeyContext } from '@/lib/auth/api-context';

import { isDryRun } from './dry-run';
import { ApiError, badRequest, toApiErrorResponse } from './respond';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const IDEMPOTENT_REPLAY_HEADER = 'Idempotent-Replayed';
export const IDEMPOTENCY_KEY_MAX_LENGTH = 255;
export const DEFAULT_LEASE_SECONDS = 300;

/** Visible ASCII only (0x21–0x7E): UUIDs, ULIDs, base64url, prefixes. */
const KEY_PATTERN = /^[\x21-\x7e]+$/;

type Db = Pick<SupabaseClient, 'rpc'>;

type ClaimOutcome = 'claimed' | 'replay' | 'mismatch' | 'in_progress';

interface ClaimRow {
  outcome: ClaimOutcome;
  claim_token: string | null;
  response_status: number | null;
  response_body: unknown;
}

/**
 * Reads and validates the `Idempotency-Key` header. `null` when absent.
 * Throws `ApiError` 400 when present but empty, longer than 255 or with
 * characters outside visible ASCII.
 */
export function readIdempotencyKey(request: Request): string | null {
  const raw = request.headers.get(IDEMPOTENCY_HEADER);
  if (raw === null) return null;
  const key = raw.trim();
  if (
    key.length === 0 ||
    key.length > IDEMPOTENCY_KEY_MAX_LENGTH ||
    !KEY_PATTERN.test(key)
  ) {
    throw badRequest(
      `Header '${IDEMPOTENCY_HEADER}' must be 1-${IDEMPOTENCY_KEY_MAX_LENGTH} visible ASCII characters`
    );
  }
  return key;
}

/**
 * JSON with object keys sorted at every level, so `{"a":1,"b":2}` and
 * `{"b":2,"a":1}` are the same request. Array order is kept (it means
 * something). Values `JSON.stringify` drops (undefined, functions) are
 * dropped the same way.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value)) ?? '';
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value !== null && typeof value === 'object') {
    // Dates, Maps etc. never reach here from a parsed JSON body; keep
    // `toJSON` semantics for anything that defines it.
    const maybe = value as { toJSON?: () => unknown };
    if (typeof maybe.toJSON === 'function') return sortKeys(maybe.toJSON());
    // defineProperty, not `out[key] =`: assigning "__proto__" would set
    // the prototype and drop the key, so two different bodies would
    // share a fingerprint (SPEC 090 F8).
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      Object.defineProperty(out, key, {
        value: sortKeys((value as Record<string, unknown>)[key]),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}

/**
 * SHA-256 (hex) of method, path, sorted query string and canonical body.
 * Two calls are "the same request" only if all four match.
 */
export function requestFingerprint(request: Request, body: unknown): string {
  const url = new URL(request.url);
  // `dry_run` is left out: a dry run never reaches the store, so only
  // `false`/`0`/absent get here, and they all mean the same real write.
  const params = [...url.searchParams.entries()]
    .filter(([k]) => k !== 'dry_run')
    .sort(([a, av], [b, bv]) => (a === b ? cmp(av, bv) : cmp(a, b)))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return createHash('sha256')
    .update(request.method.toUpperCase())
    .update('\n')
    .update(url.pathname)
    .update('\n')
    .update(params)
    .update('\n')
    .update(canonicalJson(body))
    .digest('hex');
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function storeUnavailable(): ApiError {
  return new ApiError(
    'internal',
    'Could not process the Idempotency-Key. Try again later.',
    503
  );
}

export function idempotencyKeyReused(): ApiError {
  return new ApiError(
    'idempotency_key_reused',
    `This ${IDEMPOTENCY_HEADER} was already used with a different request`,
    422
  );
}

export function idempotencyKeyInProgress(): ApiError {
  return new ApiError(
    'idempotency_key_in_progress',
    `A request with this ${IDEMPOTENCY_HEADER} is still being processed. Retry shortly.`,
    409,
    { 'Retry-After': '1' }
  );
}

async function claim(
  db: Db,
  keyId: string,
  key: string,
  hash: string,
  leaseSeconds: number
): Promise<ClaimRow> {
  const { data, error } = await db.rpc('api_idempotency_claim', {
    p_api_key_id: keyId,
    p_key: key,
    p_request_hash: hash,
    p_lease_seconds: leaseSeconds,
  });
  const row = (Array.isArray(data) ? data[0] : data) as ClaimRow | undefined;
  if (error || !row || typeof row.outcome !== 'string') {
    console.error(
      '[api/v1] api_idempotency_claim failed:',
      (error as { code?: string } | null)?.code ?? 'unexpected_value'
    );
    throw storeUnavailable();
  }
  return row;
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.clone().text();
  if (text.length === 0) return null;
  try {
    return JSON.parse(text);
  } catch {
    // Every v1 route answers JSON; a non-JSON body can't be stored as
    // jsonb. Record the status only.
    return null;
  }
}

function replay(status: number, body: unknown): NextResponse {
  const headers = { [IDEMPOTENT_REPLAY_HEADER]: 'true' };
  return body === null
    ? new NextResponse(null, { status, headers })
    : NextResponse.json(body, { status, headers });
}

/**
 * Runs `handler` at most once per (API key, `Idempotency-Key`) within
 * 24 h. See the header comment for the full contract.
 *
 * Throws `ApiError`: 400 (malformed header or `dry_run`), 422
 * `idempotency_key_reused`, 409 `idempotency_key_in_progress`, 503 when
 * the key store fails. Errors thrown by `handler` do NOT escape: they
 * become the envelope via `toApiErrorResponse` and follow the
 * record/release rule like any other response.
 */
export async function withIdempotency(
  ctx: Pick<ApiKeyContext, 'keyId' | 'supabase'>,
  request: Request,
  body: unknown,
  handler: () => Promise<NextResponse>,
  options: { leaseSeconds?: number } = {}
): Promise<NextResponse> {
  if (isDryRun(request)) return handler();
  const key = readIdempotencyKey(request);
  if (key === null) return handler();

  const db: Db = ctx.supabase;
  const hash = requestFingerprint(request, body);
  const row = await claim(
    db,
    ctx.keyId,
    key,
    hash,
    options.leaseSeconds ?? DEFAULT_LEASE_SECONDS
  );

  switch (row.outcome) {
    case 'replay':
      return replay(row.response_status ?? 200, row.response_body ?? null);
    case 'mismatch':
      throw idempotencyKeyReused();
    case 'in_progress':
      throw idempotencyKeyInProgress();
    case 'claimed':
      break;
    default:
      console.error('[api/v1] api_idempotency_claim: unknown outcome');
      throw storeUnavailable();
  }

  const token = row.claim_token;
  if (!token) {
    console.error('[api/v1] api_idempotency_claim: claimed without token');
    throw storeUnavailable();
  }

  let response: NextResponse;
  try {
    response = await handler();
  } catch (err) {
    response = toApiErrorResponse(err);
  }

  if (
    (response.status >= 400 && response.status < 500) ||
    response.status === 503
  ) {
    const { error } = await db.rpc('api_idempotency_release', {
      p_api_key_id: ctx.keyId,
      p_key: key,
      p_claim_token: token,
    });
    if (error) {
      // The claim expires with its lease; a retry before that gets 409.
      console.error(
        '[api/v1] api_idempotency_release failed:',
        (error as { code?: string }).code ?? 'unknown'
      );
    }
    return response;
  }

  const { data: stored, error } = await db.rpc('api_idempotency_complete', {
    p_api_key_id: ctx.keyId,
    p_key: key,
    p_claim_token: token,
    p_response_status: response.status,
    p_response_body: await readBody(response),
  });
  if (error || stored !== true) {
    // The work is done: answer it. Without the record, a retry after the
    // lease runs the handler again — logged so it can be noticed.
    console.error(
      '[api/v1] api_idempotency_complete did not record the response:',
      (error as { code?: string } | null)?.code ?? 'claim_lost'
    );
  }
  return response;
}
