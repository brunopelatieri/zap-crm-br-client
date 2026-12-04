// ============================================================
// Read-only tools of the `core` toolset — no opt-in needed.
//
// whoami + list/read of contacts, conversations, messages, and
// broadcast status. None of these change state, so they're safe to
// expose unconditionally. Each carries readOnlyHint (see define.ts) so
// clients can surface them without a confirmation prompt.
// ============================================================

import { z } from 'zod';
import { defineTool, type ToolDefinition } from './define.js';
import { jsonResult } from './shared.js';

const OPEN_WORLD = { openWorldHint: true } as const;

const pageSize = z
  .number()
  .int()
  .min(1)
  .max(100)
  .optional()
  .describe('Page size, 1–100 (default 50).');

export const readTools: ToolDefinition[] = [
  defineTool({
    name: 'whoami',
    toolset: 'core',
    category: 'read',
    title: 'Who am I',
    description:
      'Verify the API key and show which ZAP CRM BR account it is bound to and what scopes it carries. Call this first to discover what actions are possible.',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.me()),
  }),

  defineTool({
    name: 'list_contacts',
    toolset: 'core',
    category: 'read',
    title: 'List contacts',
    description:
      'List contacts in the CRM, newest first. Optionally filter by a free-text search (matches name or phone) or by a tag id. Results are paginated: pass the returned next_cursor to fetch the next page.',
    inputSchema: {
      search: z
        .string()
        .optional()
        .describe('Free-text search over name or phone number.'),
      tag: z.string().optional().describe('Tag id to filter by.'),
      updated_since: z
        .string()
        .optional()
        .describe(
          'Only contacts changed at or after this ISO 8601 date or date-time (with a time zone), e.g. 2026-12-01T00:00:00Z.'
        ),
      limit: pageSize,
      cursor: z
        .string()
        .optional()
        .describe('Opaque pagination cursor from a previous response.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, args) => jsonResult(await client.listContacts(args)),
  }),

  defineTool({
    name: 'get_contact',
    toolset: 'core',
    category: 'read',
    title: 'Get contact',
    description: 'Read a single contact by its id.',
    inputSchema: {
      id: z.string().describe('Contact id.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id }) => jsonResult(await client.getContact(id)),
  }),

  defineTool({
    name: 'list_conversations',
    toolset: 'core',
    category: 'read',
    title: 'List conversations',
    description:
      'List conversations, newest first. Optionally filter by status (open / pending / closed) or by contact id. Paginated.',
    inputSchema: {
      status: z
        .enum(['open', 'pending', 'closed'])
        .optional()
        .describe('Conversation status filter.'),
      contact_id: z
        .string()
        .optional()
        .describe('Only conversations for this contact.'),
      limit: pageSize,
      cursor: z.string().optional().describe('Opaque pagination cursor.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, args) =>
      jsonResult(await client.listConversations(args)),
  }),

  defineTool({
    name: 'get_conversation',
    toolset: 'core',
    category: 'read',
    title: 'Get conversation',
    description:
      'Read a single conversation by id, including its contact and tags.',
    inputSchema: {
      id: z.string().describe('Conversation id.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id }) => jsonResult(await client.getConversation(id)),
  }),

  defineTool({
    name: 'list_messages',
    toolset: 'core',
    category: 'read',
    title: 'List messages',
    description:
      'List the messages in a conversation, newest first. Each message includes its direction (inbound/outbound), delivery status, and content. Paginated.',
    inputSchema: {
      conversation_id: z
        .string()
        .describe('The conversation to read messages from.'),
      limit: pageSize,
      cursor: z.string().optional().describe('Opaque pagination cursor.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { conversation_id, limit, cursor }) =>
      jsonResult(
        await client.listConversationMessages(conversation_id, {
          limit,
          cursor,
        })
      ),
  }),

  defineTool({
    name: 'get_broadcast',
    toolset: 'core',
    category: 'read',
    title: 'Get broadcast status',
    description:
      'Read a broadcast campaign by id — its status and delivered / read / rejected counts. Use this to poll progress after launching one.',
    inputSchema: {
      id: z.string().describe('Broadcast id.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id }) => jsonResult(await client.getBroadcast(id)),
  }),
];
