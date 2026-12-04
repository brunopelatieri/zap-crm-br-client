// ============================================================
// Public API (v1) — flows glue (SPEC 090 F6, §4.6).
//
// The rules live in `src/lib/flows/service.ts` (shared with the dashboard
// routes). This module is only what the v1 routes add on top:
//
//   * `flowsApiKey` — key + scope, the config-write budget (M-18) on
//     writes, and the NON-STRICT `flows_enabled` plan item (absent =
//     allowed, explicit `false` = 403 feature_not_in_plan).
//   * `assertNoStatusField` — a create or edit body that carries `status`
//     or `is_active` is refused (400) instead of being silently ignored,
//     so a client never believes it turned a flow on (M-4, same rule as
//     automations, P-16). Turning on/off is `…/activate` / `…/deactivate`.
//   * serializers — no `account_id` / `user_id` / `flow_id` on the wire.
//   * cursor helpers for the run list (ordered by `started_at`).
// ============================================================

import { requireApiKey, type ApiKeyContext } from '@/lib/auth/api-context';
import type { ApiScope } from '@/lib/api-keys/scopes';
import {
  FLOW_STATUSES,
  type ApiFlowRun,
  type FlowStatus,
  type FlowWithNodes,
  type FlowWritePreview,
} from '@/lib/flows/service';
import type { FlowNodeRow, FlowRow } from '@/lib/flows/types';
import { badRequestError } from '@/lib/service/errors';
import { ServiceError } from '@/lib/service/types';
import { checkMediaInAccount } from '@/lib/storage/media-ownership';
import type { ServiceCtx, WriteOutcome } from '@/lib/service/types';
import {
  assertReferencesInAccount,
  type AutomationReference,
} from '@/lib/automations/references';

import { requirePlanThenBudget } from './guards';
import { encodeCursor } from './pagination';

/**
 * Guards of every `/api/v1/flows` route, in order: key and scope (401/403,
 * plus the `publicApi` budget), the plan item (403 `feature_not_in_plan`,
 * or 503 when the plan can't be read), then the `publicApiConfig` budget
 * when `config` (429) — plan first, so a refusal costs no budget (Q-19).
 */
export async function flowsApiKey(
  request: Request,
  scope: Extract<ApiScope, 'flows:read' | 'flows:write'>,
  opts: { config?: boolean } = {}
): Promise<ApiKeyContext> {
  const key = await requireApiKey(request, scope);
  await requirePlanThenBudget(key, {
    feature: 'flows_enabled',
    config: opts.config,
  });
  return key;
}

/**
 * 400 when a create/edit body is JSON but not an object (the service would
 * read an array or a number as `{}` and answer 200 without changing
 * anything), or when it tries to set the state (see the header). An empty
 * body (`null`) passes: the service decides.
 */
export function assertNoStatusField(body: unknown): void {
  if (body === null) return;
  if (typeof body !== 'object' || Array.isArray(body)) {
    throw badRequestError('Request body must be a JSON object');
  }
  for (const field of ['status', 'is_active'] as const) {
    if (field in body) {
      throw badRequestError(
        `${field} cannot be set here: flows are created as drafts; use POST /api/v1/flows/{id}/activate or /deactivate`
      );
    }
  }
}

/** `?status=` of the flow list: a known status, or 400. */
export function parseFlowStatus(raw: string | null): FlowStatus | null {
  if (raw === null || raw === '') return null;
  if (!(FLOW_STATUSES as readonly string[]).includes(raw)) {
    throw badRequestError("status must be 'draft', 'active' or 'archived'");
  }
  return raw as FlowStatus;
}

export type ApiFlow = Omit<FlowRow, 'account_id' | 'user_id'>;
export type ApiFlowNode = Omit<FlowNodeRow, 'flow_id'>;

export function serializeFlow(flow: FlowRow): ApiFlow {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { account_id, user_id, ...rest } = flow;
  return rest;
}

export function serializeFlowNode(node: FlowNodeRow): ApiFlowNode {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { flow_id, ...rest } = node;
  return rest;
}

export function serializeFlowWithNodes(
  out: FlowWithNodes
): ApiFlow & { nodes: ApiFlowNode[] } {
  return {
    ...serializeFlow(out.flow),
    nodes: out.nodes.map(serializeFlowNode),
  };
}

/** Dry-run preview without the tenancy columns either. */
export function serializePreview(preview: {
  flow: Record<string, unknown>;
  nodes: unknown;
}): { flow: Record<string, unknown>; nodes: unknown } {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { account_id, user_id, ...flow } = preview.flow;
  return { flow, nodes: preview.nodes };
}

/** Serializes both sides of a write outcome (value and dry-run preview). */
export function mapFlowOutcome<O, R>(
  outcome: WriteOutcome<O, FlowWritePreview>,
  fn: (value: O) => R
): WriteOutcome<R, ReturnType<typeof serializePreview>> {
  return outcome.dryRun
    ? { dryRun: true, wouldWrite: serializePreview(outcome.wouldWrite) }
    : { dryRun: false, value: fn(outcome.value) };
}

/** `next_cursor` of a page ordered by `(created_at desc, id desc)`. */
export function flowNextCursor(
  items: { created_at: string; id: string }[],
  hasMore: boolean
): string | null {
  const last = items[items.length - 1];
  return hasMore && last ? encodeCursor(last) : null;
}

/** `next_cursor` of a run page, ordered by `(started_at desc, id desc)`. */
export function runNextCursor(
  items: ApiFlowRun[],
  hasMore: boolean
): string | null {
  const last = items[items.length - 1];
  return hasMore && last
    ? encodeCursor({ created_at: last.started_at, id: last.id })
    : null;
}

/**
 * 400 `invalid_reference` when a node names an id that is not of this
 * account (SPEC 090 F8, same rule as automations): `set_tag.tag_id` and
 * `handoff.assign_to` (an assignable member). The engine runs with the
 * service role and `set_tag` writes `contact_tags` without checking the
 * tag's account, so this is the only gate. Only the API calls it; the
 * dashboard editor keeps its behaviour.
 *
 * `send_media.config.media_url` pointing to a private-bucket file of
 * another account is refused here too (SPEC 090 Q-23), with the same rule
 * the executor applies at send time (`checkMediaInAccount`, Q-20): the
 * client learns it when saving, not when a contact reaches the node.
 */
export async function assertFlowReferences(
  ctx: ServiceCtx,
  body: unknown
): Promise<void> {
  const nodes = (body as { nodes?: unknown } | null)?.nodes;
  if (!Array.isArray(nodes)) return;
  const refs: AutomationReference[] = [];
  const media: { path: string; url: string }[] = [];
  nodes.forEach((node, i) => {
    const n = node as { node_type?: unknown; config?: unknown } | null;
    const config = (n?.config ?? {}) as Record<string, unknown>;
    if (n?.node_type === 'send_media' && typeof config.media_url === 'string') {
      media.push({
        path: `nodes[${i}].config.media_url`,
        url: config.media_url,
      });
    }
    if (n?.node_type === 'set_tag' && typeof config.tag_id === 'string') {
      refs.push({
        kind: 'tag',
        id: config.tag_id,
        path: `nodes[${i}].config.tag_id`,
      });
    }
    if (
      n?.node_type === 'handoff' &&
      typeof config.assign_to === 'string' &&
      config.assign_to.trim() !== ''
    ) {
      refs.push({
        kind: 'member',
        id: config.assign_to,
        path: `nodes[${i}].config.assign_to`,
      });
    }
  });
  const badMedia: { path: string; kind: string; id: string }[] = [];
  for (const m of media) {
    const own = await checkMediaInAccount(ctx.db, ctx.accountId, m.url);
    if (!own.ok) badMedia.push({ path: m.path, kind: 'media', id: own.path });
  }
  try {
    await assertReferencesInAccount(ctx, refs);
  } catch (err) {
    // Report every bad reference at once: media first, then the rest.
    if (
      badMedia.length > 0 &&
      err instanceof ServiceError &&
      err.code === 'invalid_reference'
    ) {
      const rest =
        (err.details as { references?: unknown[] } | undefined)?.references ??
        [];
      throw new ServiceError(err.code, err.message, err.status, {
        ...(err.details as object),
        references: [...badMedia, ...rest],
      });
    }
    throw err;
  }
  if (badMedia.length > 0) {
    throw new ServiceError(
      'invalid_reference',
      'Some ids do not belong to this account',
      400,
      { references: badMedia }
    );
  }
}
