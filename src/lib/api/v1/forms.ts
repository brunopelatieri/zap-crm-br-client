// ============================================================
// Public API (v1) — forms glue (SPEC 090 F4, §4.5).
//
// The rules live in `src/lib/forms/service.ts` (shared with the dashboard
// routes). This module is only what the v1 routes add on top:
//
//   * `formsApiKey` — key + scope, the config-write budget (M-18) on
//     writes, and the STRICT `forms_enabled` plan item (absent = blocked).
//   * serializers — no `account_id` / `user_id` on the wire; responses
//     carry `contact` instead of the PostgREST embed name.
//   * `publicOrigin` — the deployment's public origin for form links
//     (`NEXT_PUBLIC_SITE_URL`, then the proxy headers), never a raw host.
// ============================================================

import { requireApiKey, type ApiKeyContext } from '@/lib/auth/api-context';
import type { ApiResponseFile, ApiResponseRow } from '@/lib/forms/service';
import type { Form, FormField } from '@/lib/forms/types';
import { resolveRequestOrigin } from '@/lib/http/request-origin';
import type { WriteOutcome } from '@/lib/service/types';
import type { ApiScope } from '@/lib/api-keys/scopes';

import { isDryRun } from './dry-run';
import { requirePlanThenBudget } from './guards';
import { badRequest } from './respond';

/**
 * Guards of every `/api/v1/forms` route, in order: key and scope (401/403,
 * plus the `publicApi` budget), the plan item (403 `feature_not_in_plan`),
 * then the `publicApiConfig` budget when `config` (429) — plan first, so
 * a refusal costs no budget (Q-19, `guards.ts`).
 */
export async function formsApiKey(
  request: Request,
  scope: Extract<ApiScope, 'forms:read' | 'forms:write' | 'forms:delete'>,
  opts: { config?: boolean } = {}
): Promise<ApiKeyContext> {
  const key = await requireApiKey(request, scope);
  await requirePlanThenBudget(key, {
    feature: 'forms_enabled',
    config: opts.config,
  });
  return key;
}

/**
 * Endpoints without a simulation (DELETE, erase responses, links):
 * ignoring `?dry_run=true` would let the caller believe it simulated an
 * irreversible call. `true`/`1` → 400; `false`/`0` pass; anything else is
 * already 400 in `isDryRun`.
 */
export function rejectDryRun(request: Request): void {
  if (isDryRun(request)) {
    throw badRequest("This endpoint does not support 'dry_run'");
  }
}

/** Parsed JSON body; `null` when empty (the service decides whether a body
 *  is required). Malformed JSON is a 400, never read as "no body". */
export async function readJsonBody(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw badRequest('Request body must be valid JSON');
  }
}

/** Origin of public form links. */
export function publicOrigin(request: Request): string {
  return resolveRequestOrigin(request, new URL(request.url).origin);
}

/** Maps the written value, keeps a dry run as is. */
export function mapWritten<O, P, R>(
  outcome: WriteOutcome<O, P>,
  fn: (value: O) => R
): WriteOutcome<R, P> {
  return outcome.dryRun ? outcome : { dryRun: false, value: fn(outcome.value) };
}

export type ApiForm = Omit<Form, 'account_id' | 'user_id'>;
export type ApiFormField = Omit<FormField, 'account_id' | 'form_id'>;

export function serializeForm(form: Form): ApiForm {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { account_id, user_id, ...rest } = form;
  return rest;
}

export function serializeField(field: FormField): ApiFormField {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { account_id, form_id, ...rest } = field;
  return rest;
}

export function serializeFormWithFields(out: {
  form: Form;
  fields: FormField[];
}): ApiForm & { fields: ApiFormField[] } {
  return { ...serializeForm(out.form), fields: out.fields.map(serializeField) };
}

export function serializeResponse(
  row: ApiResponseRow
): Record<string, unknown> {
  const { contacts, ...rest } = row as ApiResponseRow & { contacts?: unknown };
  return { ...rest, contact: contacts ?? null };
}

export function serializeResponseWithFiles(out: {
  response: ApiResponseRow;
  files: ApiResponseFile[];
}): Record<string, unknown> {
  return { ...serializeResponse(out.response), files: out.files };
}
