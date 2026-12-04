// ============================================================
// Broadcast tool of the `core` toolset — category `broadcast`, the
// highest-risk action.
//
// Registered only when ZAPCRM_ENABLE_BROADCASTS is set. A single call
// can message up to 1000 people, so on top of the env gate the tool
// goes through the confirmation gate (confirm.ts): without
// `confirm: true` it sends nothing and returns a summary for the user
// to approve. Marked destructive so hosts prompt before running it.
// ============================================================

import { z } from 'zod';
import { confirmField, quoted, requireConfirm } from './confirm.js';
import { defineTool, type ToolDefinition } from './define.js';
import { jsonResult } from './shared.js';

/** How many recipients the refusal summary lists before eliding. */
const PREVIEW_RECIPIENTS = 10;

export const broadcastTools: ToolDefinition[] = [
  defineTool({
    name: 'send_broadcast',
    toolset: 'core',
    category: 'broadcast',
    title: 'Send broadcast',
    description:
      'Launch a template broadcast to a list of recipients (up to 1000). This sends a real WhatsApp template message to every recipient — a mass, irreversible action. Call it first without confirm to get a summary, show the full recipient list and template to the user for approval, then call again with confirm=true. The call returns fast; poll get_broadcast for delivery progress.',
    inputSchema: {
      name: z
        .string()
        .describe(
          'A name for this broadcast campaign (for your own reference).'
        ),
      template_name: z.string().describe('Meta-approved template name.'),
      template_language: z
        .string()
        .describe('Template language code, e.g. "en_US".'),
      channel_id: z
        .string()
        .optional()
        .describe(
          'Which of the account’s official numbers to send from (SPEC 065). Omit to use the account’s default Cloud channel. Must belong to the same WABA as template_name, or the call fails with template_waba_mismatch — use whoami to see the account’s channels.'
        ),
      recipients: z
        .array(
          z.object({
            to: z.string().describe('Recipient phone number in E.164 format.'),
            params: z
              .array(z.string())
              .optional()
              .describe(
                'Positional template body variables for this recipient.'
              ),
          })
        )
        .min(1)
        .max(1000)
        .describe(
          'Recipients (1–1000). Invalid numbers are dropped and counted as rejected.'
        ),
      confirm: confirmField,
    },
    annotations: { openWorldHint: true },
    run: async (client, { confirm, ...body }) => {
      const refusal = requireConfirm(confirm, {
        action:
          `Launch broadcast ${quoted(body.name)} with template ${quoted(body.template_name)} ` +
          `(${body.template_language}) to ${body.recipients.length} recipient(s). ` +
          'Every recipient receives a real WhatsApp message.',
        details: {
          channel_id: body.channel_id ?? '(account default Cloud channel)',
          recipients: body.recipients.slice(0, PREVIEW_RECIPIENTS),
          more_recipients: Math.max(
            0,
            body.recipients.length - PREVIEW_RECIPIENTS
          ),
        },
      });
      if (refusal) return refusal;
      return jsonResult(await client.sendBroadcast(body));
    },
  }),
];
