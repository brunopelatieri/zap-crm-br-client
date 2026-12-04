// ============================================================
// Data-write tools of the `core` toolset — category `write`,
// registered only when ZAPCRM_ENABLE_WRITES is set.
//
// These change data or send a WhatsApp message. They are gated so a
// read-only deployment never exposes them to the model at all. (The
// API key's scopes are still enforced server-side; a call without the
// right scope returns a clean `forbidden` error.)
// ============================================================

import { z } from 'zod';
import { defineTool, type ToolDefinition } from './define.js';
import { jsonResult } from './shared.js';

const templateSchema = z
  .object({
    name: z.string().describe('Meta-approved template name.'),
    language: z.string().describe('Template language code, e.g. "en_US".'),
    params: z
      .array(z.string())
      .optional()
      .describe('Positional body variables, in order.'),
  })
  .describe('Template payload — required when type is "template".');

// No destructiveHint here: per the MCP spec it defaults to true for a
// non-read-only tool, which is the right default for a real send.
const OPEN_WORLD = { openWorldHint: true } as const;

export const writeTools: ToolDefinition[] = [
  defineTool({
    name: 'send_message',
    toolset: 'core',
    category: 'write',
    title: 'Send WhatsApp message',
    description:
      'Send a WhatsApp message to a phone number (E.164, e.g. +14155550123). The contact and conversation are found-or-created automatically. Use type "text" for a free-form message (only valid inside the 24-hour customer-service window), or "template" to send an approved template (required to open a new conversation). Media types (image/video/document/audio) require a media_url. This sends a real message to a real person — confirm the recipient and content with the user before calling.',
    inputSchema: {
      to: z
        .string()
        .describe('Recipient phone number in E.164 format, e.g. +14155550123.'),
      type: z
        .enum(['text', 'template', 'image', 'video', 'document', 'audio'])
        .default('text')
        .describe('Message type. Defaults to "text".'),
      text: z
        .string()
        .optional()
        .describe('Message body for "text", or the caption for a media type.'),
      media_url: z
        .string()
        .url()
        .optional()
        .describe(
          'Publicly reachable URL of the media file (required for media types).'
        ),
      filename: z
        .string()
        .optional()
        .describe('File name for a "document" send.'),
      template: templateSchema.optional(),
      reply_to_message_id: z
        .string()
        .optional()
        .describe(
          'Optional id of a message in the same conversation to reply to.'
        ),
    },
    annotations: OPEN_WORLD,
    run: async (client, args) => jsonResult(await client.sendMessage(args)),
  }),

  defineTool({
    name: 'create_contact',
    toolset: 'core',
    category: 'write',
    title: 'Create contact',
    description:
      'Create a contact by phone number (E.164, required). Find-or-create: if a contact with that phone already exists it is returned unchanged. Optional: name, email, company, and tags (tag names, created if missing).',
    inputSchema: {
      phone: z
        .string()
        .describe('Phone number in E.164 format, e.g. +14155550123.'),
      name: z.string().optional(),
      email: z.string().email().optional(),
      company: z.string().optional(),
      tags: z
        .array(z.string())
        .optional()
        .describe('Tag names; created if they do not exist.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, args) => jsonResult(await client.createContact(args)),
  }),

  defineTool({
    name: 'update_contact',
    toolset: 'core',
    category: 'write',
    title: 'Update contact',
    description:
      'Update an existing contact. Only the fields you pass are changed. Pass tags (an array of tag names) to replace the contact’s tags entirely. Pass custom_fields to set custom field values by field id or name (see list_custom_fields); null or "" clears one, fields not named are untouched.',
    inputSchema: {
      id: z.string().describe('Contact id.'),
      name: z.string().optional(),
      email: z.string().email().optional(),
      company: z.string().optional(),
      tags: z
        .array(z.string())
        .optional()
        .describe('Replaces the contact’s tags.'),
      custom_fields: z
        .record(
          z.string(),
          z.union([z.string(), z.number(), z.boolean(), z.null()])
        )
        .optional()
        .describe(
          '{ "<field id or name>": value } — up to 50; null or "" clears the value.'
        ),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, ...body }) =>
      jsonResult(await client.updateContact(id, body)),
  }),
];
