// ============================================================
// Public API (v1) — broadcasts glue (SPEC 090 F7, §4.4).
//
// The rules live in `src/lib/broadcasts/service.ts`. This module is what
// the v1 routes add on top:
//
//   * `broadcastsApiKey` — key + scope (one, or any of several), the
//     NON-strict `broadcasts_enabled` plan item (M-12), then the
//     `publicApiConfig` budget on draft writes (M-18) or the `broadcast`
//     bucket per key on schedule/send (their `?dry_run=true` pays
//     `publicApiConfig` instead, Q-17). Plan before budgets (Q-19).
//   * body parsers — typed and closed: unknown keys and wrong types are
//     400 `bad_request` before the service runs. The public body is
//     snake_case; the service speaks the dashboard's camelCase
//     `AudienceConfig`. Only filter audiences (`all`, `tags`,
//     `custom_field`) or a `recipients` phone list (no per-recipient
//     `params`, P-9) are accepted; `staged` and `csv` are dashboard-only.
//   * `serializeBroadcast` — no `account_id` / `user_id` on the wire;
//     the raw `audience_filter` becomes the public `audience`.
// ============================================================

import {
  requireApiKey,
  requireApiKeyAny,
  type ApiKeyContext,
} from '@/lib/auth/api-context';
import type { ApiScope } from '@/lib/api-keys/scopes';
import type { CustomFieldOperator } from '@/lib/audience/estimate';
import { parseVariableMap } from '@/lib/broadcasts/parse-audience';
import {
  DEFAULT_TIME_ZONE,
  isValidTimeZone,
} from '@/lib/broadcasts/send-window';
import {
  LISTABLE_STATUSES,
  type BroadcastRow,
  type DraftCreateInput,
  type DraftPatch,
  type FilterAudience,
  type VariableMap,
} from '@/lib/broadcasts/service';
import { normalizeContactPhone } from '@/lib/phone/br';
import { checkRateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import { badRequestError } from '@/lib/service/errors';
import {
  serializeUnlessRef,
  type WrittenRef,
} from '@/lib/service/read-after-write';
import type { BroadcastStatus } from '@/types';

import { isDryRun } from './dry-run';
import { requirePlanThenBudget } from './guards';
import { badRequest, rateLimited } from './respond';

type BroadcastScope = Extract<
  ApiScope,
  'broadcasts:read' | 'broadcasts:write' | 'broadcasts:send'
>;

/**
 * Guards of the new broadcast routes, in order: key and scope (401/403,
 * `publicApi`), the plan item (403 `feature_not_in_plan`), then the
 * `publicApiConfig` budget (`config`) or the `broadcast` bucket per key
 * (`launch`: schedule/send, 5/min like the dashboard's per-user bucket).
 * Plan first: a refusal costs no budget (Q-19, `guards.ts`).
 *
 * A `launch` route called with `?dry_run=true` launches nothing: it pays
 * `publicApiConfig` (20/min) and leaves the launch bucket alone, so the
 * MCP preview before a confirmed launch does not cost two of the five
 * launches a minute (SPEC 090 Q-17). A malformed `dry_run` is 400 here,
 * before the plan is read or any budget is paid.
 */
export async function broadcastsApiKey(
  request: Request,
  scope: BroadcastScope | readonly BroadcastScope[],
  opts: { config?: boolean; launch?: boolean } = {}
): Promise<ApiKeyContext> {
  const key =
    typeof scope === 'string'
      ? await requireApiKey(request, scope)
      : await requireApiKeyAny(request, scope);
  const dryLaunch = opts.launch === true && isDryRun(request);
  await requirePlanThenBudget(key, {
    feature: 'broadcasts_enabled',
    config: opts.config === true || dryLaunch,
    budget:
      opts.launch && !dryLaunch ? () => requireLaunchBudget(key) : undefined,
  });
  return key;
}

/** The dashboard's `broadcast` bucket (5/min), per API key. */
export function requireLaunchBudget(key: Pick<ApiKeyContext, 'keyId'>): void {
  const limit = checkRateLimit(
    `broadcast:apikey:${key.keyId}`,
    RATE_LIMITS.broadcast
  );
  if (!limit.success) throw rateLimited(limit);
}

// ------------------------------------------------------------
// Bodies
// ------------------------------------------------------------

/** Same cap as the immediate `POST /broadcasts` (per request). */
export const MAX_DRAFT_RECIPIENTS = 1000;
const NAME_MAX = 200;
const URL_MAX = 2048;
const OPERATORS: CustomFieldOperator[] = ['is', 'is_not', 'contains'];

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function assertKnownKeys(
  body: Record<string, unknown>,
  allowed: readonly string[],
  where = ''
): void {
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      throw badRequestError(`'${where}${key}' is not a known field`);
    }
  }
}

function optionalString(
  body: Record<string, unknown>,
  key: string,
  max: number
): string | undefined {
  const v = body[key];
  if (v === undefined) return undefined;
  if (typeof v !== 'string') throw badRequestError(`'${key}' must be a string`);
  if (v.length > max) {
    throw badRequestError(`'${key}' is longer than ${max} characters`);
  }
  return v;
}

function requiredString(
  body: Record<string, unknown>,
  key: string,
  max: number
): string {
  const v = optionalString(body, key, max);
  if (!v || !v.trim()) throw badRequestError(`'${key}' is required`);
  return v.trim();
}

function parseChannelId(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string' || !raw.trim()) {
    throw badRequestError("'channel_id' must be a string or null");
  }
  return raw.trim();
}

function parseHeaderMediaUrl(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  if (typeof raw !== 'string' || raw.length > URL_MAX) {
    throw badRequestError("'header_media_url' must be a URL string");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw badRequestError("'header_media_url' must be an absolute URL");
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw badRequestError("'header_media_url' must be an http(s) URL");
  }
  return raw;
}

function parseVariables(raw: unknown): VariableMap | undefined {
  if (raw === undefined) return undefined;
  const parsed = parseVariableMap(raw);
  if (!parsed) {
    throw badRequestError(
      "'template_variables' must map each placeholder to { type: 'static' | 'field' | 'custom_field', value: string, fallback?: string }"
    );
  }
  return parsed;
}

function stringList(raw: unknown, path: string, required: boolean): string[] {
  if (raw === undefined && !required) return [];
  if (
    !Array.isArray(raw) ||
    raw.some((v) => typeof v !== 'string' || !v.trim())
  ) {
    throw badRequestError(`'${path}' must be an array of ids`);
  }
  if (required && raw.length === 0) {
    throw badRequestError(`'${path}' must not be empty`);
  }
  return [...new Set((raw as string[]).map((v) => v.trim()))];
}

/** Public `audience` → the dashboard's `AudienceConfig` (filters only). */
export function parseAudience(raw: unknown): FilterAudience {
  if (!isPlainObject(raw)) {
    throw badRequestError("'audience' must be an object");
  }
  const type = raw.type;
  const exclude = stringList(
    raw.exclude_tag_ids,
    'audience.exclude_tag_ids',
    false
  );
  const withExclude = exclude.length > 0 ? { excludeTagIds: exclude } : {};

  if (type === 'all') {
    assertKnownKeys(raw, ['type', 'exclude_tag_ids'], 'audience.');
    return { type: 'all', ...withExclude };
  }
  if (type === 'tags') {
    assertKnownKeys(raw, ['type', 'tag_ids', 'exclude_tag_ids'], 'audience.');
    return {
      type: 'tags',
      tagIds: stringList(raw.tag_ids, 'audience.tag_ids', true),
      ...withExclude,
    };
  }
  if (type === 'custom_field') {
    assertKnownKeys(
      raw,
      ['type', 'custom_field', 'exclude_tag_ids'],
      'audience.'
    );
    const cf = raw.custom_field;
    if (!isPlainObject(cf)) {
      throw badRequestError("'audience.custom_field' must be an object");
    }
    assertKnownKeys(
      cf,
      ['field_id', 'operator', 'value'],
      'audience.custom_field.'
    );
    if (typeof cf.field_id !== 'string' || !cf.field_id.trim()) {
      throw badRequestError("'audience.custom_field.field_id' is required");
    }
    if (!OPERATORS.includes(cf.operator as CustomFieldOperator)) {
      throw badRequestError(
        `'audience.custom_field.operator' must be one of: ${OPERATORS.join(', ')}`
      );
    }
    if (typeof cf.value !== 'string' || !cf.value) {
      throw badRequestError("'audience.custom_field.value' is required");
    }
    return {
      type: 'custom_field',
      customField: {
        fieldId: cf.field_id.trim(),
        operator: cf.operator as CustomFieldOperator,
        value: cf.value,
      },
      ...withExclude,
    };
  }
  throw badRequestError(
    "'audience.type' must be one of: all, tags, custom_field (for a list of phone numbers, send 'recipients' instead)"
  );
}

/** `recipients: [{ to }]` → normalized, de-duplicated phones. */
export function parseRecipients(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw badRequestError("'recipients' must be a non-empty array of { to }");
  }
  if (raw.length > MAX_DRAFT_RECIPIENTS) {
    throw badRequestError(
      `'recipients' is capped at ${MAX_DRAFT_RECIPIENTS} per request`
    );
  }
  const seen = new Set<string>();
  const phones: string[] = [];
  raw.forEach((item, i) => {
    if (!isPlainObject(item)) {
      throw badRequestError(`'recipients[${i}]' must be an object`);
    }
    if ('params' in item) {
      throw badRequestError(
        `'recipients[${i}].params' is not accepted in a draft: per-recipient parameters exist only in the immediate send; map placeholders with 'template_variables'`
      );
    }
    assertKnownKeys(item, ['to'], `recipients[${i}].`);
    if (typeof item.to !== 'string') {
      throw badRequestError(`'recipients[${i}].to' must be a string`);
    }
    const normalized = normalizeContactPhone(item.to);
    if (!normalized.ok) {
      throw badRequestError(
        `'recipients[${i}].to' is not a valid phone number (${normalized.reason})`
      );
    }
    if (seen.has(normalized.phone)) return;
    seen.add(normalized.phone);
    phones.push(normalized.phone);
  });
  return phones;
}

const CREATE_KEYS = [
  'draft',
  'name',
  'template_name',
  'template_language',
  'channel_id',
  'template_variables',
  'header_media_url',
  'audience',
  'recipients',
] as const;

/** Body of `POST /broadcasts` with `draft: true`. */
export function parseDraftCreate(body: unknown): DraftCreateInput {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  assertKnownKeys(body, CREATE_KEYS);
  const hasAudience = body.audience !== undefined;
  const hasRecipients = body.recipients !== undefined;
  if (hasAudience === hasRecipients) {
    throw badRequestError("Send exactly one of 'audience' or 'recipients'");
  }
  const channelId = parseChannelId(body.channel_id);
  const headerMediaUrl = parseHeaderMediaUrl(body.header_media_url);
  return {
    name: optionalString(body, 'name', NAME_MAX)?.trim() || undefined,
    templateName: requiredString(body, 'template_name', NAME_MAX),
    templateLanguage:
      optionalString(body, 'template_language', 20)?.trim() || 'en_US',
    ...(channelId !== undefined ? { channelId } : {}),
    variables: parseVariables(body.template_variables) ?? {},
    ...(headerMediaUrl !== undefined ? { headerMediaUrl } : {}),
    ...(hasAudience
      ? { audience: parseAudience(body.audience) }
      : { recipients: parseRecipients(body.recipients) }),
  };
}

const PATCH_KEYS = [
  'name',
  'template_name',
  'template_language',
  'channel_id',
  'template_variables',
  'header_media_url',
  'audience',
] as const;

/** Body of `PATCH /broadcasts/{id}`: only the keys sent change. */
export function parseDraftPatch(body: unknown): DraftPatch {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  if ('recipients' in body) {
    throw badRequestError(
      "'recipients' can only be set when the draft is created: delete the draft and create a new one"
    );
  }
  for (const key of ['status', 'scheduled_at', 'draft']) {
    if (key in body) {
      throw badRequestError(
        `'${key}' is not accepted: use POST /api/v1/broadcasts/{id}/schedule, /send or /cancel`
      );
    }
  }
  assertKnownKeys(body, PATCH_KEYS);
  const patch: DraftPatch = {};
  const name = optionalString(body, 'name', NAME_MAX);
  if (name !== undefined) patch.name = name;
  if (body.template_name !== undefined) {
    patch.templateName = requiredString(body, 'template_name', NAME_MAX);
  }
  if (body.template_language !== undefined) {
    patch.templateLanguage = requiredString(body, 'template_language', 20);
  }
  const channelId = parseChannelId(body.channel_id);
  if (channelId !== undefined) patch.channelId = channelId;
  const variables = parseVariables(body.template_variables);
  if (variables !== undefined) patch.variables = variables;
  const header = parseHeaderMediaUrl(body.header_media_url);
  if (header !== undefined) patch.headerMediaUrl = header;
  if (body.audience !== undefined)
    patch.audience = parseAudience(body.audience);
  return patch;
}

function parseTimeZone(raw: unknown): string {
  if (raw === undefined || raw === null) return DEFAULT_TIME_ZONE;
  if (!isValidTimeZone(raw)) {
    throw badRequestError(
      "'time_zone' must be an IANA time zone, e.g. America/Sao_Paulo"
    );
  }
  return raw;
}

function parseWindowOverride(raw: unknown): boolean {
  if (raw === undefined || raw === null) return false;
  if (typeof raw !== 'boolean') {
    throw badRequestError("'window_override' must be a boolean");
  }
  return raw;
}

/** Body of `POST /broadcasts/{id}/schedule`. */
export function parseScheduleBody(body: unknown): {
  scheduledAt: Date;
  timeZone: string;
  windowOverride: boolean;
} {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  assertKnownKeys(body, ['scheduled_at', 'time_zone', 'window_override']);
  if (typeof body.scheduled_at !== 'string' || !body.scheduled_at) {
    throw badRequestError("'scheduled_at' must be an ISO 8601 date string");
  }
  const at = new Date(body.scheduled_at);
  if (Number.isNaN(at.getTime())) {
    throw badRequestError("'scheduled_at' is not a valid date");
  }
  return {
    scheduledAt: at,
    timeZone: parseTimeZone(body.time_zone),
    windowOverride: parseWindowOverride(body.window_override),
  };
}

/** Body of `POST /broadcasts/{id}/send` (may be empty). */
export function parseSendBody(body: unknown): {
  timeZone: string;
  windowOverride: boolean;
} {
  if (body === null || body === undefined) {
    return { timeZone: DEFAULT_TIME_ZONE, windowOverride: false };
  }
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  assertKnownKeys(body, ['time_zone', 'window_override']);
  return {
    timeZone: parseTimeZone(body.time_zone),
    windowOverride: parseWindowOverride(body.window_override),
  };
}

/** `?status=` of the list; anything else is 400. */
export function parseStatusFilter(
  request: Request
): BroadcastStatus | undefined {
  const raw = new URL(request.url).searchParams.get('status');
  if (raw === null || raw === '') return undefined;
  if (!(LISTABLE_STATUSES as readonly string[]).includes(raw)) {
    throw badRequest(
      `'status' must be one of: ${LISTABLE_STATUSES.join(', ')}`
    );
  }
  return raw as BroadcastStatus;
}

// ------------------------------------------------------------
// Wire shape
// ------------------------------------------------------------

export type ApiAudience =
  | { type: 'all'; exclude_tag_ids?: string[] }
  | { type: 'tags'; tag_ids: string[]; exclude_tag_ids?: string[] }
  | {
      type: 'custom_field';
      custom_field: { field_id: string; operator: string; value: string };
      exclude_tag_ids?: string[];
    }
  /** A fixed recipient list: `recipients` of the API, or a list triaged
   *  (or imported) in the dashboard. */
  | { type: 'staged' };

function ids(v: unknown): string[] | undefined {
  return Array.isArray(v) && v.every((x) => typeof x === 'string')
    ? (v as string[])
    : undefined;
}

export function publicAudience(raw: unknown): ApiAudience | null {
  if (!isPlainObject(raw)) return null;
  const exclude = ids(raw.excludeTagIds);
  const withExclude = exclude?.length ? { exclude_tag_ids: exclude } : {};
  switch (raw.type) {
    case 'all':
      return { type: 'all', ...withExclude };
    case 'tags':
      return { type: 'tags', tag_ids: ids(raw.tagIds) ?? [], ...withExclude };
    case 'custom_field': {
      const cf = isPlainObject(raw.customField) ? raw.customField : {};
      return {
        type: 'custom_field',
        custom_field: {
          field_id: String(cf.fieldId ?? ''),
          operator: String(cf.operator ?? ''),
          value: String(cf.value ?? ''),
        },
        ...withExclude,
      };
    }
    case 'staged':
    case 'csv':
      return { type: 'staged' };
    default:
      return null;
  }
}

export function serializeBroadcast(row: BroadcastRow) {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    source: row.source ?? 'dashboard',
    template_name: row.template_name,
    template_language: row.template_language,
    template_variables: parseVariableMap(row.template_variables) ?? {},
    channel_id: row.channel_id,
    header_media_url: row.header_media_url,
    audience: publicAudience(row.audience_filter),
    scheduled_at: row.scheduled_at,
    scheduled_timezone: row.scheduled_timezone,
    window_override: row.window_override ?? false,
    check_before_send: row.check_before_send ?? false,
    ab_test: row.variant_label
      ? {
          variant: row.variant_label,
          parent_broadcast_id: row.parent_broadcast_id,
          split_percent: row.ab_split_percent,
        }
      : null,
    total_recipients: row.total_recipients ?? 0,
    sent_count: row.sent_count ?? 0,
    delivered_count: row.delivered_count ?? 0,
    read_count: row.read_count ?? 0,
    replied_count: row.replied_count ?? 0,
    failed_count: row.failed_count ?? 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * A written broadcast: the re-read row serialized, or just `{ id }` when
 * the write committed and the re-read failed (Q-22,
 * `src/lib/service/read-after-write.ts`).
 */
export function serializeWrittenBroadcast(row: BroadcastRow | WrittenRef) {
  return serializeUnlessRef(row, serializeBroadcast);
}
