// ============================================================
// Broadcast tools — toolset `broadcasts` (SPEC 090 F7).
//
// Reading and drafting are `write` (ZAPCRM_ENABLE_WRITES): a draft never
// sends. Putting a broadcast in production — `schedule_broadcast` and
// `send_broadcast_draft` — is `broadcast` (ZAPCRM_ENABLE_BROADCASTS), the
// highest-risk category, and needs confirm=true: without it the tool asks
// the server for a DRY RUN (state, send window, number, template, the Meta
// 24 h tier and, for send, the estimated audience) and returns that as
// the summary to approve. Nothing is sent or scheduled without confirm.
//
// `update_broadcast_draft` on a SCHEDULED broadcast needs confirm too
// (Q-18): it reads the broadcast first and, without confirm, returns what
// would change; a draft is edited freely.
// `cancel_broadcast` (unschedule: back to draft) needs confirm too, and
// `delete_broadcast_draft` reads the broadcast first and needs confirm
// plus expected_name equal to its current name.
//
// `send_broadcast` and `get_broadcast` of the `core` toolset keep working
// as before (immediate launch with per-recipient params; poll by id).
// ============================================================

import { z } from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { WacrmClient } from '../client.js';
import {
  confirmField,
  expectedNameField,
  quoted,
  requireConfirm,
  requireDeleteConfirm,
  requireLiveEditConfirm,
  type Preview,
} from './confirm.js';
import { defineTool, type ToolDefinition } from './define.js';
import { errorResult, jsonResult } from './shared.js';

const OPEN_WORLD = { openWorldHint: true } as const;

const STATUSES = [
  'draft',
  'scheduled',
  'sending',
  'sent',
  'failed',
  'streaming',
  'awaiting_check',
] as const;

const broadcastId = z.string().describe('Broadcast id (see list_broadcasts).');
const dryRun = z
  .boolean()
  .optional()
  .describe(
    'true = validate without saving anything; the result says what would be written.'
  );
const timeZone = z
  .string()
  .optional()
  .describe(
    'IANA time zone the send window is checked in, e.g. "America/Sao_Paulo" (the default).'
  );
const windowOverride = z
  .boolean()
  .optional()
  .describe(
    'true = send/schedule outside the allowed send window (weekdays 09:00–20:00). Recorded in the audit trail; only with the user’s explicit approval.'
  );

const audience = z
  .discriminatedUnion('type', [
    z.object({
      type: z.literal('all'),
      exclude_tag_ids: z.array(z.string()).optional(),
    }),
    z.object({
      type: z.literal('tags'),
      tag_ids: z.array(z.string()).min(1),
      exclude_tag_ids: z.array(z.string()).optional(),
    }),
    z.object({
      type: z.literal('custom_field'),
      custom_field: z.object({
        field_id: z.string(),
        operator: z.enum(['is', 'is_not', 'contains']),
        value: z.string(),
      }),
      exclude_tag_ids: z.array(z.string()).optional(),
    }),
  ])
  .describe(
    'Who receives it, resolved when it is sent: everyone ("all"), contacts with any of tag_ids ("tags"), or a custom field match ("custom_field"); exclude_tag_ids removes contacts. Ids from list_tags / list_custom_fields. Opted-out contacts are always left out.'
  );

const templateVariables = z
  .record(
    z.string(),
    z.object({
      type: z.enum(['static', 'field', 'custom_field']),
      value: z.string(),
      fallback: z.string().optional(),
    })
  )
  .describe(
    'Template placeholder → value, the same for every recipient: { "1": { "type": "field", "value": "name" } }. "static" is literal text, "field" a contact field, "custom_field" a custom field id. For "field"/"custom_field", "fallback" is the text used when the contact has that field empty (a name that is just the contact\'s own phone number counts as empty); without it the contact does not receive the message.'
  );

const draftFields = {
  name: z.string().min(1).max(200).optional(),
  template_name: z
    .string()
    .describe('Meta-approved template name (list_templates).'),
  template_language: z
    .string()
    .optional()
    .describe('Template language code, e.g. "pt_BR" (default "en_US").'),
  channel_id: z
    .string()
    .nullable()
    .optional()
    .describe(
      'Official number to send from; omit/null = the account’s default Cloud channel. Must share the WABA of the template.'
    ),
  template_variables: templateVariables.optional(),
  header_media_url: z
    .string()
    .nullable()
    .optional()
    .describe(
      'http(s) URL of the header image/video/document, if the template has one.'
    ),
};

interface BroadcastSummary {
  id: string;
  name: string;
  status: string | null;
  template_name: string | null;
  template_language: string | null;
  channel_id: string | null;
  audience: unknown;
  scheduled_at: string | null;
  scheduled_timezone: string | null;
  ab_test: unknown;
}

function summaryOf(data: unknown, id: string): BroadcastSummary {
  const b = (data ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    id,
    name: str(b.name) ?? '',
    status: str(b.status),
    template_name: str(b.template_name),
    template_language: str(b.template_language),
    channel_id: str(b.channel_id),
    audience: b.audience ?? null,
    scheduled_at: str(b.scheduled_at),
    scheduled_timezone: str(b.scheduled_timezone),
    ab_test: b.ab_test ?? null,
  };
}

/** Only the keys the caller actually passed (undefined = untouched). */
function definedOnly(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  );
}

async function scheduleBroadcast(
  client: WacrmClient,
  args: {
    id: string;
    scheduled_at: string;
    time_zone?: string;
    window_override?: boolean;
    confirm?: boolean;
  }
): Promise<CallToolResult> {
  const { id, confirm, ...rest } = args;
  const body = definedOnly(rest);
  if (confirm !== true) {
    const broadcast = summaryOf((await client.getBroadcast(id)).data, id);
    // The server's own verdict: state, window, number and template.
    const check = (await client.scheduleBroadcast(id, body, true)).data;
    const preview: Preview = {
      action: `Schedule broadcast ${quoted(broadcast.name)} (template ${quoted(broadcast.template_name)}) for ${args.scheduled_at}${args.time_zone ? ` (${args.time_zone})` : ''}. At that time it sends a real WhatsApp message to every contact in its audience; cancel_broadcast unschedules it until then.`,
      details: { broadcast, server_check: check },
    };
    return requireConfirm(confirm, preview)!;
  }
  return jsonResult(await client.scheduleBroadcast(id, body));
}

async function sendBroadcastDraft(
  client: WacrmClient,
  args: {
    id: string;
    time_zone?: string;
    window_override?: boolean;
    confirm?: boolean;
  }
): Promise<CallToolResult> {
  const { id, confirm, ...rest } = args;
  const body = definedOnly(rest);
  if (confirm !== true) {
    const broadcast = summaryOf((await client.getBroadcast(id)).data, id);
    const check = (await client.sendBroadcastDraft(id, body, true)).data as {
      would_write?: { estimated_recipients?: unknown } | null;
    };
    const estimated = check?.would_write?.estimated_recipients;
    const estimate =
      typeof estimated === 'number'
        ? `about ${estimated} contact(s)`
        : 'every contact in its audience';
    const preview: Preview = {
      action: `Send broadcast ${quoted(broadcast.name)} (template ${quoted(broadcast.template_name)}) NOW to ${estimate}. Every recipient receives a real WhatsApp message; this cannot be undone.`,
      details: { broadcast, server_check: check },
    };
    return requireConfirm(confirm, preview)!;
  }
  return jsonResult(await client.sendBroadcastDraft(id, body));
}

async function cancelBroadcast(
  client: WacrmClient,
  args: { id: string; confirm?: boolean }
): Promise<CallToolResult> {
  if (args.confirm !== true) {
    const broadcast = summaryOf(
      (await client.getBroadcast(args.id)).data,
      args.id
    );
    if (broadcast.status !== 'scheduled') {
      return errorResult(
        `Broadcast ${quoted(broadcast.name)} is ${quoted(broadcast.status)}, not scheduled: only a scheduled broadcast can be cancelled (a send in progress cannot be stopped). Nothing was changed.`
      );
    }
    const preview: Preview = {
      action: `Unschedule broadcast ${quoted(broadcast.name)} (scheduled for ${quoted(broadcast.scheduled_at)}): it goes back to draft and is not sent${broadcast.ab_test ? '; its A/B variant B is unscheduled too' : ''}.`,
      details: broadcast,
    };
    return requireConfirm(args.confirm, preview)!;
  }
  return jsonResult(await client.cancelBroadcast(args.id));
}

async function deleteBroadcastDraft(
  client: WacrmClient,
  args: { id: string; expected_name?: string; confirm?: boolean }
): Promise<CallToolResult> {
  const broadcast = summaryOf(
    (await client.getBroadcast(args.id)).data,
    args.id
  );
  const preview: Preview = {
    action: `Delete draft broadcast ${quoted(broadcast.name)} permanently. This cannot be undone. Only drafts can be deleted (a sent broadcast is history).`,
    details: broadcast,
  };
  const gate = requireDeleteConfirm(args, broadcast.name, preview);
  if (gate) return gate;
  return jsonResult(await client.deleteBroadcastDraft(args.id));
}

export const broadcastsTools: ToolDefinition[] = [
  defineTool({
    name: 'list_broadcasts',
    toolset: 'broadcasts',
    category: 'read',
    title: 'List broadcasts',
    description:
      'List the account’s broadcast campaigns, newest first, with status, audience, schedule and delivery counts. Filter by status (e.g. "draft", "scheduled").',
    inputSchema: {
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe('Page size (default 50).'),
      cursor: z
        .string()
        .optional()
        .describe('next_cursor from the previous page.'),
      status: z.enum(STATUSES).optional().describe('Only this status.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, query) =>
      jsonResult(await client.listBroadcasts(query)),
  }),

  defineTool({
    name: 'create_broadcast_draft',
    toolset: 'broadcasts',
    category: 'write',
    title: 'Create broadcast draft',
    description:
      'Create a DRAFT broadcast. It sends nothing: use schedule_broadcast or send_broadcast_draft afterwards. Pass exactly one of audience (a filter, resolved at send time) or recipients (a fixed phone list, no per-recipient params — map placeholders with template_variables). Ids must be of the account (catalog tools). Use dry_run=true first.',
    inputSchema: {
      ...draftFields,
      audience: audience.optional(),
      recipients: z
        .array(
          z.object({
            to: z.string().describe('Phone number in E.164 format.'),
          })
        )
        .min(1)
        .max(1000)
        .optional()
        .describe(
          'Fixed list of up to 1000 phones (instead of audience). Contacts that got a marketing message recently may be left out by the account’s cooldown.'
        ),
      dry_run: dryRun,
    },
    annotations: OPEN_WORLD,
    run: async (client, { dry_run, ...body }) => {
      if ((body.audience === undefined) === (body.recipients === undefined)) {
        return errorResult(
          'Pass exactly one of audience or recipients. Nothing was created.'
        );
      }
      return jsonResult(
        await client.createBroadcastDraft(definedOnly(body), dry_run)
      );
    },
  }),

  defineTool({
    name: 'update_broadcast_draft',
    toolset: 'broadcasts',
    category: 'write',
    confirmation: 'confirm',
    title: 'Edit broadcast draft',
    description:
      'Edit a draft or a scheduled broadcast: name, template, number, variables, header media and — only on a draft with a filter audience — the audience. Only the arguments passed change. It never changes the state (use schedule_broadcast, send_broadcast_draft, cancel_broadcast). Editing a SCHEDULED broadcast needs confirm=true: without it nothing changes and the tool returns what would change — show it to the user, get approval, then call again with confirm=true. A draft needs no confirm. Use dry_run=true first.',
    inputSchema: {
      id: broadcastId,
      ...draftFields,
      template_name: draftFields.template_name.optional(),
      audience: audience.optional(),
      dry_run: dryRun,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, dry_run, confirm, ...changes }) => {
      const body = definedOnly(changes);
      if (Object.keys(body).length === 0) {
        return errorResult('Nothing to update: pass at least one field.');
      }
      if (dry_run !== true && confirm !== true) {
        const broadcast = summaryOf((await client.getBroadcast(id)).data, id);
        // Only a known draft skips the gate; a sent one is refused by the
        // server after confirm anyway.
        const gate = requireLiveEditConfirm(
          { confirm, dry_run },
          broadcast.status === 'draft'
            ? null
            : {
                what: `broadcast ${quoted(broadcast.name)} (template ${quoted(broadcast.template_name)})`,
                state:
                  broadcast.status === 'scheduled'
                    ? `SCHEDULED for ${quoted(broadcast.scheduled_at)}`
                    : quoted(broadcast.status),
                consequence:
                  'at the scheduled time every contact in its audience gets the edited message',
                current: broadcast,
                changes: body,
              }
        );
        if (gate) return gate;
      }
      return jsonResult(await client.updateBroadcastDraft(id, body, dry_run));
    },
  }),

  defineTool({
    name: 'cancel_broadcast',
    toolset: 'broadcasts',
    category: 'write',
    confirmation: 'confirm',
    title: 'Unschedule broadcast',
    description:
      'Unschedule a SCHEDULED broadcast: it goes back to draft and is not sent (an A/B test takes its B variant along). It cannot stop a send already in progress. Without confirm=true it changes nothing and returns a summary — show it to the user, get approval, then call again with confirm=true.',
    inputSchema: { id: broadcastId, confirm: confirmField },
    annotations: OPEN_WORLD,
    run: cancelBroadcast,
  }),

  defineTool({
    name: 'delete_broadcast_draft',
    toolset: 'broadcasts',
    category: 'delete',
    title: 'Delete broadcast draft',
    description:
      'Delete a DRAFT broadcast permanently. Requires confirm=true and expected_name equal to the broadcast’s current name (read it with get_broadcast or list_broadcasts). A scheduled broadcast must be unscheduled first (cancel_broadcast); a sent one cannot be deleted.',
    inputSchema: {
      id: broadcastId,
      expected_name: expectedNameField,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: deleteBroadcastDraft,
  }),

  defineTool({
    name: 'schedule_broadcast',
    toolset: 'broadcasts',
    category: 'broadcast',
    title: 'Schedule broadcast',
    description:
      'Schedule a DRAFT broadcast to be sent at scheduled_at (1 minute to 90 days ahead). At that time it messages every contact in its audience for real. Outside the send window (weekdays 09:00–20:00 in time_zone) it is refused with a suggested time, unless window_override=true. Without confirm=true it schedules nothing: the server checks it (dry run) and the tool returns a summary — show it to the user, get approval, then call again with confirm=true.',
    inputSchema: {
      id: broadcastId,
      scheduled_at: z
        .string()
        .describe('ISO 8601 date-time, e.g. "2026-12-08T12:00:00-03:00".'),
      time_zone: timeZone,
      window_override: windowOverride,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: scheduleBroadcast,
  }),

  defineTool({
    name: 'send_broadcast_draft',
    toolset: 'broadcasts',
    category: 'broadcast',
    title: 'Send broadcast draft now',
    description:
      'Send a DRAFT broadcast now to its audience — a mass, irreversible action (a scheduled one must be unscheduled first). Respects the send window, opt-outs and the number’s Meta 24 h tier. Without confirm=true it sends nothing: the server checks it (dry run, with the estimated audience) and the tool returns a summary — show it to the user, get approval, then call again with confirm=true. Poll get_broadcast for progress.',
    inputSchema: {
      id: broadcastId,
      time_zone: timeZone,
      window_override: windowOverride,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: sendBroadcastDraft,
  }),
];
