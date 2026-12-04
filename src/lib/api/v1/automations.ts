// ============================================================
// Public API (v1) — automations glue (SPEC 090 F5, §4.6).
//
// The rules live in `src/lib/automations/service.ts` (shared with the
// dashboard routes). This module is only what the v1 routes add on top:
//
//   * `automationsApiKey` — key + scope, and the config-write budget
//     (M-18) on writes. Automations have NO plan item (§5.2).
//   * `parseAutomationCreate` / `parseAutomationPatch` — the public body
//     is typed and closed: unknown keys, wrong types and `is_active`
//     (P-16: activating is `…/activate`) are 400 `bad_request` before
//     the service runs; an unknown `template` is 400 `unknown_template`.
//     Step ids are never accepted (they would go straight into the
//     primary key of `automation_steps`); steps are replaced as a whole.
//   * serializers — no `account_id` / `user_id` on the wire.
// ============================================================

import { requireApiKey, type ApiKeyContext } from '@/lib/auth/api-context';
import type { ApiScope } from '@/lib/api-keys/scopes';
import {
  AUTOMATION_DESCRIPTION_MAX,
  AUTOMATION_MAX_DEPTH,
  AUTOMATION_MAX_STEPS,
  AUTOMATION_NAME_MAX,
  STEP_TYPES,
  TEMPLATE_SLUGS,
  TRIGGER_TYPES,
} from '@/lib/automations/schema';
import {
  getAutomation,
  type AutomationDetail,
  type AutomationRow,
} from '@/lib/automations/service';
import type { BuilderStepInput } from '@/lib/automations/steps-tree';
import { isUuid } from '@/lib/api/uuid';
import { badRequestError } from '@/lib/service/errors';
import {
  readAfterWrite,
  serializeUnlessRef,
  type WrittenRef,
} from '@/lib/service/read-after-write';
import {
  ServiceError,
  type ServiceCtx,
  type WriteOutcome,
} from '@/lib/service/types';

import { requirePlanThenBudget } from './guards';
import { badRequest } from './respond';

/** Key + scope (401/403, `publicApi`), then `publicApiConfig` on writes. */
export async function automationsApiKey(
  request: Request,
  scope: Extract<ApiScope, 'automations:read' | 'automations:write'>,
  opts: { config?: boolean } = {}
): Promise<ApiKeyContext> {
  const key = await requireApiKey(request, scope);
  await requirePlanThenBudget(key, { config: opts.config });
  return key;
}

// ------------------------------------------------------------
// Bodies
// ------------------------------------------------------------

export interface ParsedAutomationBody {
  name?: string;
  description?: string | null;
  trigger_type?: string;
  trigger_config?: Record<string, unknown>;
  channel_id?: string | null;
  steps?: BuilderStepInput[];
  template?: string;
}

const COMMON_KEYS = [
  'name',
  'description',
  'trigger_type',
  'trigger_config',
  'channel_id',
  'steps',
] as const;

const ACTIVATE_HINT =
  "'is_active' is not accepted: automations are created inactive; use POST /api/v1/automations/{id}/activate or /deactivate";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function parseSteps(raw: unknown): BuilderStepInput[] {
  if (!Array.isArray(raw)) throw badRequestError("'steps' must be an array");
  let count = 0;
  const walk = (list: unknown[], path: string, depth: number) => {
    if (depth > AUTOMATION_MAX_DEPTH) {
      throw badRequestError(
        `'steps' nests more than ${AUTOMATION_MAX_DEPTH} conditions`
      );
    }
    return list.map((item, i): BuilderStepInput => {
      const at = `${path}[${i}]`;
      if (++count > AUTOMATION_MAX_STEPS) {
        throw badRequestError(
          `'steps' has more than ${AUTOMATION_MAX_STEPS} steps in total`
        );
      }
      if (!isPlainObject(item)) {
        throw badRequestError(`'${at}' must be an object`);
      }
      for (const key of Object.keys(item)) {
        if (!['step_type', 'step_config', 'branches'].includes(key)) {
          throw badRequestError(
            key === 'id'
              ? `'${at}.id' is not accepted: steps are replaced as a whole`
              : `'${at}.${key}' is not a known field`
          );
        }
      }
      const type = item.step_type;
      if (
        typeof type !== 'string' ||
        !(STEP_TYPES as string[]).includes(type)
      ) {
        throw badRequestError(
          `'${at}.step_type' must be one of: ${STEP_TYPES.join(', ')}`
        );
      }
      const config = item.step_config ?? {};
      if (!isPlainObject(config)) {
        throw badRequestError(`'${at}.step_config' must be an object`);
      }
      const step: BuilderStepInput = { step_type: type, step_config: config };
      if (item.branches !== undefined) {
        if (type !== 'condition') {
          throw badRequestError(
            `'${at}.branches' is only allowed on a condition step`
          );
        }
        if (!isPlainObject(item.branches)) {
          throw badRequestError(`'${at}.branches' must be an object`);
        }
        const branches: { yes?: BuilderStepInput[]; no?: BuilderStepInput[] } =
          {};
        for (const [key, value] of Object.entries(item.branches)) {
          if (key !== 'yes' && key !== 'no') {
            throw badRequestError(
              `'${at}.branches.${key}' is not a known branch (yes, no)`
            );
          }
          if (!Array.isArray(value)) {
            throw badRequestError(`'${at}.branches.${key}' must be an array`);
          }
          branches[key] = walk(value, `${at}.branches.${key}`, depth + 1);
        }
        step.branches = branches;
      }
      return step;
    });
  };
  return walk(raw, 'steps', 0);
}

function parseCommon(
  body: Record<string, unknown>,
  allowed: readonly string[]
): ParsedAutomationBody {
  if ('is_active' in body) throw badRequestError(ACTIVATE_HINT);
  for (const key of Object.keys(body)) {
    if (!allowed.includes(key)) {
      throw badRequestError(`'${key}' is not a known field`);
    }
  }
  const out: ParsedAutomationBody = {};

  if ('name' in body) {
    const name = body.name;
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      name.length > AUTOMATION_NAME_MAX
    ) {
      throw badRequestError(
        `'name' must be a non-empty string of at most ${AUTOMATION_NAME_MAX} characters`
      );
    }
    out.name = name.trim();
  }
  if ('description' in body) {
    const d = body.description;
    if (
      d !== null &&
      (typeof d !== 'string' || d.length > AUTOMATION_DESCRIPTION_MAX)
    ) {
      throw badRequestError(
        `'description' must be a string of at most ${AUTOMATION_DESCRIPTION_MAX} characters, or null`
      );
    }
    out.description = d as string | null;
  }
  if ('trigger_type' in body) {
    const t = body.trigger_type;
    if (typeof t !== 'string' || !(TRIGGER_TYPES as string[]).includes(t)) {
      throw badRequestError(
        `'trigger_type' must be one of: ${TRIGGER_TYPES.join(', ')}`
      );
    }
    out.trigger_type = t;
  }
  if ('trigger_config' in body) {
    if (!isPlainObject(body.trigger_config)) {
      throw badRequestError("'trigger_config' must be an object");
    }
    out.trigger_config = body.trigger_config;
  }
  if ('channel_id' in body) {
    const c = body.channel_id;
    if (c !== null && !isUuid(c)) {
      throw badRequestError("'channel_id' must be a channel id (uuid) or null");
    }
    out.channel_id = c as string | null;
  }
  if ('steps' in body) out.steps = parseSteps(body.steps);
  return out;
}

function requireObject(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  return body;
}

/** `POST /api/v1/automations`. */
export function parseAutomationCreate(body: unknown): ParsedAutomationBody {
  const obj = requireObject(body);
  const out = parseCommon(obj, [...COMMON_KEYS, 'template']);
  if ('template' in obj) {
    if (
      typeof obj.template !== 'string' ||
      !(TEMPLATE_SLUGS as string[]).includes(obj.template)
    ) {
      throw new ServiceError(
        'unknown_template',
        `'template' must be one of: ${TEMPLATE_SLUGS.join(', ')}`,
        400
      );
    }
    out.template = obj.template;
  }
  if (!out.template && (!out.name || !out.trigger_type)) {
    throw badRequestError(
      "'name' and 'trigger_type' are required (unless 'template' is given)"
    );
  }
  return out;
}

/** `PATCH /api/v1/automations/{id}`: at least one field. */
export function parseAutomationPatch(body: unknown): ParsedAutomationBody {
  const obj = requireObject(body);
  const out = parseCommon(obj, COMMON_KEYS);
  if (Object.keys(out).length === 0) {
    throw badRequestError('Nothing to update: send at least one field');
  }
  return out;
}

/** `?is_active=true|false` (absent = both). */
export function parseActiveFilter(request: Request): boolean | null {
  const raw = new URL(request.url).searchParams.get('is_active');
  if (raw === null) return null;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw badRequest("Query parameter 'is_active' must be 'true' or 'false'");
}

/** `?trigger_type=` (absent = all). */
export function parseTriggerFilter(request: Request): string | null {
  const raw = new URL(request.url).searchParams.get('trigger_type');
  if (raw === null) return null;
  if (!(TRIGGER_TYPES as string[]).includes(raw)) {
    throw badRequest(
      `Query parameter 'trigger_type' must be one of: ${TRIGGER_TYPES.join(', ')}`
    );
  }
  return raw;
}

// ------------------------------------------------------------
// Serializers
// ------------------------------------------------------------

export type ApiAutomation = Omit<AutomationRow, 'account_id' | 'user_id'>;

export function serializeAutomation(row: AutomationRow): ApiAutomation {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { account_id, user_id, ...rest } = row;
  return rest;
}

export function serializeAutomationDetail(
  detail: AutomationDetail
): ApiAutomation & { steps: AutomationDetail['steps'] } {
  return { ...serializeAutomation(detail.automation), steps: detail.steps };
}

// ------------------------------------------------------------
// Write helpers shared by the routes
// ------------------------------------------------------------

/**
 * A real write answers with the automation as it is now (re-read, with
 * the step tree and its new ids); a dry run keeps the service preview.
 * The write has committed by now: if the re-read fails, the answer is
 * still the success, with just `{ id }` (Q-22, `read-after-write.ts`).
 */
export async function withAutomationDetail<P>(
  ctx: ServiceCtx,
  outcome: WriteOutcome<{ id: string }, P>
): Promise<
  WriteOutcome<ReturnType<typeof serializeAutomationDetail> | WrittenRef, P>
> {
  if (outcome.dryRun) return outcome;
  const { id } = outcome.value;
  const detail = await readAfterWrite('automation', id, () =>
    getAutomation(ctx, { id })
  );
  return {
    dryRun: false,
    value: serializeUnlessRef(detail, serializeAutomationDetail),
  };
}
