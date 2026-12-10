// ============================================================
// `platform` toolset — the platform owner's tools (SPEC 091 F4a).
//
// Registered ONLY when ZAPCRM_PLATFORM_KEY is set, and never through
// ZAPCRM_TOOLSETS or `all`: it is a separate set over another API
// (/api/platform/v1) with another key. Reads are always on; the account
// writes need ZAPCRM_PLATFORM_ENABLE_WRITES (off by default).
//
// Every account write needs `confirm: true` AND `expected_account_name`
// equal to the account's current name (SPEC 091 A-16): the tool reads
// the account first, refuses without confirm (returning a summary to
// show the user), and refuses a wrong name without echoing the right
// one, so the model has to read the account itself.
//
// There is no tool that deletes an account, a user or a member, and
// there never will be (A-19, ratified). `platformTool` refuses such a
// name when the module loads, and registration.test.ts checks it again.
// ============================================================

import { z } from 'zod';
import type {
  McpServer,
  ToolCallback,
} from '@modelcontextprotocol/sdk/server/mcp.js';
import type {
  ShapeOutput,
  ZodRawShapeCompat,
} from '@modelcontextprotocol/sdk/server/zod-compat.js';
import type {
  CallToolResult,
  ToolAnnotations,
} from '@modelcontextprotocol/sdk/types.js';
import type { PlatformClient } from '../platform-client.js';
import { confirmField, quoted, requireConfirm } from './confirm.js';
import { handle, jsonResult } from './shared.js';

export type PlatformToolCategory = 'read' | 'write';

export interface PlatformToolDefinition {
  readonly name: string;
  readonly category: PlatformToolCategory;
  /** `confirm_account`: confirm + expected_account_name (A-16). */
  readonly confirmation: 'none' | 'confirm_account';
  readonly annotations: ToolAnnotations;
  register(server: McpServer, client: PlatformClient): void;
}

interface PlatformToolSpec<S extends ZodRawShapeCompat> {
  name: string;
  category: PlatformToolCategory;
  title: string;
  description: string;
  inputSchema: S;
  run: (
    client: PlatformClient,
    args: ShapeOutput<S>
  ) => Promise<CallToolResult>;
}

/** A-19: words no platform tool name may carry. */
export const FORBIDDEN_PLATFORM_VERBS =
  /(^|_)(delete|remove|destroy|purge|erase|drop|wipe)(_|$)/;

export function platformTool<S extends ZodRawShapeCompat>(
  spec: PlatformToolSpec<S>
): PlatformToolDefinition {
  const fail = (why: string): never => {
    throw new Error(`Platform tool ${spec.name}: ${why}`);
  };
  if (FORBIDDEN_PLATFORM_VERBS.test(spec.name)) {
    fail('the platform toolset never deletes anything (SPEC 091 A-19).');
  }
  const optional = (key: string) => {
    const field = (spec.inputSchema as Record<string, unknown>)[key] as
      { isOptional?: () => boolean } | undefined;
    return typeof field?.isOptional === 'function' && field.isOptional();
  };
  const confirmation = spec.category === 'write' ? 'confirm_account' : 'none';
  if (
    confirmation === 'confirm_account' &&
    (!optional('confirm') || !optional('expected_account_name'))
  ) {
    fail('write tools need optional `confirm` and `expected_account_name`.');
  }
  const annotations: ToolAnnotations = {
    title: spec.title,
    readOnlyHint: spec.category === 'read',
    openWorldHint: true,
    ...(spec.category === 'write'
      ? { destructiveHint: true, idempotentHint: false }
      : {}),
  };
  return {
    name: spec.name,
    category: spec.category,
    confirmation,
    annotations,
    register(server, client) {
      const callback = handle((args: ShapeOutput<S>) => spec.run(client, args));
      server.registerTool(
        spec.name,
        {
          title: spec.title,
          description: spec.description,
          inputSchema: spec.inputSchema,
          annotations,
        },
        callback as unknown as ToolCallback<S>
      );
    },
  };
}

// --- Confirmation gate (A-16) ----------------------------------------

export const expectedAccountNameField = z
  .string()
  .optional()
  .describe(
    'Required to run: the exact current name of the account, as read with get_account (or, for a plan request, list_plan_requests). The call is refused if it does not match.'
  );

const accountIdField = z
  .string()
  .uuid()
  .describe('The account id (accountId from list_accounts or get_account).');

/** The account's current name, from GET /accounts/{id}. */
async function accountName(
  client: PlatformClient,
  accountId: string
): Promise<string> {
  const res = (await client.getAccount(accountId)) as {
    data?: { account?: { accountName?: unknown } };
  };
  const name = res.data?.account?.accountName;
  return typeof name === 'string' ? name : '';
}

/**
 * Refusal (preview without confirm; mismatch without echoing the name)
 * or `null` when the call may proceed.
 */
export function requireAccountConfirm(
  args: { confirm?: boolean; expected_account_name?: string },
  actualName: string,
  preview: { action: string; details?: unknown }
): CallToolResult | null {
  const refusal = requireConfirm(args.confirm, preview);
  if (refusal) return refusal;
  const expected = args.expected_account_name?.trim();
  if (!expected || !actualName || expected !== actualName.trim()) {
    return {
      content: [
        {
          type: 'text',
          text:
            'Not executed: expected_account_name does not match the name of the account. Nothing was changed.\n' +
            `expected_account_name received: ${expected ? JSON.stringify(expected) : '(missing)'}.\n` +
            'Read the account with get_account, confirm with the user that it is the right one, and pass its exact name.',
        },
      ],
      isError: true,
    };
  }
  return null;
}

async function gated(
  client: PlatformClient,
  args: {
    account_id: string;
    confirm?: boolean;
    expected_account_name?: string;
  },
  action: (name: string) => string,
  details: unknown,
  run: () => Promise<unknown>
): Promise<CallToolResult> {
  const name = await accountName(client, args.account_id);
  const gate = requireAccountConfirm(args, name, {
    action: action(quoted(name)),
    details,
  });
  if (gate) return gate;
  return jsonResult(await run());
}

const confirmShape = {
  confirm: confirmField,
  expected_account_name: expectedAccountNameField,
};

// --- Tools -----------------------------------------------------------

const PLAN_STATUSES = [
  'trialing',
  'active',
  'past_due',
  'suspended',
  'canceled',
] as const;

const PAYMENT_METHODS = [
  'pix',
  'boleto',
  'card',
  'transfer',
  'cash',
  'other',
] as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD.');

export const platformTools: PlatformToolDefinition[] = [
  platformTool({
    name: 'platform_summary',
    category: 'read',
    title: 'Platform overview',
    description:
      'Overview of the whole platform: accounts by plan and status, blocked accounts, due dates, pending plan requests, quotas on or off. Owner key only.',
    inputSchema: {},
    run: async (client) => jsonResult(await client.summary()),
  }),

  platformTool({
    name: 'list_accounts',
    category: 'read',
    title: 'List accounts (platform)',
    description:
      'List the accounts of the platform with plan, status, due date and counts. Metadata only: never contacts, conversations or messages. Paginated by page/page_size.',
    inputSchema: {
      q: z.string().optional().describe('Search by account name.'),
      plan: z.string().optional().describe('Only this plan code.'),
      status: z.enum(PLAN_STATUSES).optional(),
      blocked: z.boolean().optional(),
      expiring_in_days: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('Due within this many days.'),
      expired: z.boolean().optional().describe('Only accounts past due.'),
      overage: z.boolean().optional().describe('Only accounts over a quota.'),
      page: z.number().int().min(1).optional(),
      page_size: z.number().int().min(1).max(100).optional(),
    },
    run: async (client, a) =>
      jsonResult(
        await client.listAccounts({
          q: a.q,
          plan: a.plan,
          status: a.status,
          blocked: a.blocked,
          expiringInDays: a.expiring_in_days,
          expired: a.expired,
          overage: a.overage,
          page: a.page,
          pageSize: a.page_size,
        })
      ),
  }),

  platformTool({
    name: 'get_account',
    category: 'read',
    title: 'Get account (platform)',
    description:
      'One account: name, plan, status, due date, blocking, usage against quota, and members by id, role and blocking only (no e-mail, no name). Read it before any account write: the write needs its exact name.',
    inputSchema: { account_id: accountIdField },
    run: async (client, { account_id }) =>
      jsonResult(await client.getAccount(account_id)),
  }),

  platformTool({
    name: 'list_plans',
    category: 'read',
    title: 'List plans',
    description: 'The plan catalogue: codes, names, prices, limits.',
    inputSchema: {},
    run: async (client) => jsonResult(await client.listPlans()),
  }),

  platformTool({
    name: 'list_plan_requests',
    category: 'read',
    title: 'List plan change requests',
    description:
      'Plan change requests made by accounts, with the account name and the plan asked for. Pending by default.',
    inputSchema: {
      status: z
        .enum(['pending', 'approved', 'rejected', 'all'])
        .optional()
        .describe('Defaults to pending.'),
    },
    run: async (client, { status }) =>
      jsonResult(await client.listPlanRequests(status)),
  }),

  platformTool({
    name: 'list_platform_audit',
    category: 'read',
    title: 'List platform audit log',
    description:
      'What was done on the platform, newest first: who (console:<e-mail, masked> or api:<key prefix>), what and on which account. E-mail addresses come masked. Paginated by cursor.',
    inputSchema: {
      account_id: z.string().uuid().optional(),
      action: z
        .string()
        .regex(/^[a-z_]+(\.[a-z_]+)*$/)
        .optional()
        .describe('e.g. account.block, plan.change.'),
      limit: z.number().int().min(1).max(100).optional(),
      cursor: z.string().optional(),
    },
    run: async (client, a) =>
      jsonResult(
        await client.listAudit({
          accountId: a.account_id,
          action: a.action,
          limit: a.limit,
          cursor: a.cursor,
        })
      ),
  }),

  // --- Account writes (ZAPCRM_PLATFORM_ENABLE_WRITES) ----------------

  platformTool({
    name: 'block_account',
    category: 'write',
    title: 'Block account',
    description:
      'Block an account: its members lose access to the CRM until it is unblocked (incoming messages are still stored). Never your own account. Needs confirm=true and expected_account_name.',
    inputSchema: {
      account_id: accountIdField,
      reason: z.string().max(500).optional(),
      ...confirmShape,
    },
    run: (client, a) =>
      gated(
        client,
        a,
        (name) =>
          `Block account ${name}: its members lose access until it is unblocked.`,
        { reason: a.reason ?? null },
        () => client.blockAccount(a.account_id, a.reason)
      ),
  }),

  platformTool({
    name: 'unblock_account',
    category: 'write',
    title: 'Unblock account',
    description:
      'Unblock an account: its members get access back. Needs confirm=true and expected_account_name.',
    inputSchema: { account_id: accountIdField, ...confirmShape },
    run: (client, a) =>
      gated(
        client,
        a,
        (name) => `Unblock account ${name}: its members get access back.`,
        undefined,
        () => client.unblockAccount(a.account_id)
      ),
  }),

  platformTool({
    name: 'change_account_plan',
    category: 'write',
    title: 'Change account plan',
    description:
      'Change the plan (and optionally the status and limit overrides) of an account. Never your own account. Needs confirm=true and expected_account_name.',
    inputSchema: {
      account_id: accountIdField,
      plan_code: z.string().min(1).describe('A code from list_plans.'),
      status: z.enum(PLAN_STATUSES).optional(),
      limit_overrides: z
        .record(z.string(), z.number().int().min(0).nullable())
        .optional()
        .describe('Per-limit overrides; null removes one.'),
      reason: z.string().max(500).optional(),
      ...confirmShape,
    },
    run: (client, a) => {
      const body = {
        planCode: a.plan_code,
        ...(a.status ? { status: a.status } : {}),
        ...(a.limit_overrides ? { limitOverrides: a.limit_overrides } : {}),
        ...(a.reason ? { reason: a.reason } : {}),
      };
      return gated(
        client,
        a,
        (name) => `Change the plan of account ${name}.`,
        body,
        () => client.changeAccountPlan(a.account_id, body)
      );
    },
  }),

  platformTool({
    name: 'set_account_period_end',
    category: 'write',
    title: 'Set account due date',
    description:
      'Set the due date of an account’s plan (from today up to 3 years ahead). Never your own account. Needs confirm=true and expected_account_name.',
    inputSchema: {
      account_id: accountIdField,
      date: isoDate.describe('New due date, YYYY-MM-DD.'),
      billing_cycle: z.enum(['monthly', 'yearly']).optional(),
      reason: z.string().max(500).optional(),
      ...confirmShape,
    },
    run: (client, a) => {
      const body = {
        date: a.date,
        ...(a.billing_cycle ? { billingCycle: a.billing_cycle } : {}),
        ...(a.reason ? { reason: a.reason } : {}),
      };
      return gated(
        client,
        a,
        (name) => `Set the due date of account ${name} to ${a.date}.`,
        body,
        () => client.setAccountPeriodEnd(a.account_id, body)
      );
    },
  }),

  platformTool({
    name: 'record_manual_payment',
    category: 'write',
    title: 'Record manual payment',
    description:
      'Record a payment received outside the CRM (Pix, boleto…) and move the due date forward by the periods paid. payment_ref identifies the payment: the same ref twice is applied once. Never your own account. Needs confirm=true and expected_account_name.',
    inputSchema: {
      account_id: accountIdField,
      paid_at: isoDate.describe(
        'Payment date, YYYY-MM-DD (up to 365 days ago).'
      ),
      periods: z.number().int().min(1).max(12),
      method: z.enum(PAYMENT_METHODS),
      payment_ref: z
        .string()
        .min(1)
        .max(200)
        .describe(
          'Identifier of the payment (Pix end-to-end id, boleto number…).'
        ),
      amount_cents: z.number().int().min(0).optional(),
      note: z.string().max(500).optional(),
      ...confirmShape,
    },
    run: (client, a) => {
      const body = {
        paidAt: a.paid_at,
        periods: a.periods,
        method: a.method,
        paymentRef: a.payment_ref,
        ...(a.amount_cents !== undefined
          ? { amountCents: a.amount_cents }
          : {}),
        ...(a.note ? { note: a.note } : {}),
      };
      return gated(
        client,
        a,
        (name) =>
          `Record a manual payment for account ${name} and move its due date forward by ${a.periods} period(s).`,
        body,
        () => client.recordManualPayment(a.account_id, body)
      );
    },
  }),

  platformTool({
    name: 'resolve_plan_request',
    category: 'write',
    title: 'Resolve plan change request',
    description:
      'Approve (changes the account’s plan) or reject a pending plan change request. expected_account_name is the name of the account that made the request. Needs confirm=true.',
    inputSchema: {
      request_id: z.string().uuid(),
      decision: z.enum(['approved', 'rejected']),
      note: z.string().max(500).optional(),
      ...confirmShape,
    },
    run: async (client, a) => {
      const res = (await client.getPlanRequest(a.request_id)) as {
        data?: {
          request?: {
            accounts?: { name?: unknown } | null;
            plans?: { code?: unknown } | null;
            status?: unknown;
          };
        };
      };
      const request = res.data?.request;
      const name =
        typeof request?.accounts?.name === 'string'
          ? request.accounts.name
          : '';
      const gate = requireAccountConfirm(a, name, {
        action:
          a.decision === 'approved'
            ? `Approve the plan change request of account ${quoted(name)}: its plan becomes ${quoted(request?.plans?.code)}.`
            : `Reject the plan change request of account ${quoted(name)}.`,
        details: { status: request?.status ?? null, note: a.note ?? null },
      });
      if (gate) return gate;
      return jsonResult(
        await client.resolvePlanRequest(a.request_id, {
          decision: a.decision,
          ...(a.note ? { note: a.note } : {}),
        })
      );
    },
  }),
];

/** The platform tools this configuration exposes. */
export function selectPlatformTools(
  platform: { enableWrites: boolean },
  tools: readonly PlatformToolDefinition[] = platformTools
): PlatformToolDefinition[] {
  return tools.filter(
    (tool) => tool.category === 'read' || platform.enableWrites
  );
}

/** Registers the selected platform tools and returns their names. */
export function registerPlatformTools(
  server: McpServer,
  client: PlatformClient,
  platform: { enableWrites: boolean }
): string[] {
  const selected = selectPlatformTools(platform);
  for (const tool of selected) tool.register(server, client);
  return selected.map((tool) => tool.name);
}
