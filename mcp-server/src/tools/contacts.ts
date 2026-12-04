// ============================================================
// Contact management tools — toolset `contacts` (SPEC 090 F2).
//
// Tags and consent are `write` (ZAPCRM_ENABLE_WRITES); deleting a
// contact is `delete` (ZAPCRM_ENABLE_DELETES) and goes through the
// confirmation gate: confirm=true plus expected_name equal to the
// contact's current name — or its phone, since a contact may have no
// name. The tool reads the contact first, so the summary shows exactly
// who would be deleted.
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
  type Preview,
} from './confirm.js';
import { defineTool, type ToolDefinition } from './define.js';
import { jsonResult } from './shared.js';

const OPEN_WORLD = { openWorldHint: true } as const;

const contactId = z.string().describe('Contact id.');

interface ContactSummary {
  id: string;
  name: string | null;
  phone: string;
}

function summaryOf(data: unknown, id: string): ContactSummary {
  const c = (data ?? {}) as { name?: unknown; phone?: unknown };
  return {
    id,
    name: typeof c.name === 'string' && c.name.trim() ? c.name : null,
    phone: typeof c.phone === 'string' ? c.phone : '',
  };
}

async function deleteContact(
  client: WacrmClient,
  args: { id: string; expected_name?: string; confirm?: boolean }
): Promise<CallToolResult> {
  // Read first: the summary must say who would be deleted, and the
  // name check needs the current values.
  const contact = summaryOf((await client.getContact(args.id)).data, args.id);
  const label = contact.name ?? contact.phone;
  const preview: Preview = {
    action: `Delete contact ${quoted(label)} (${quoted(contact.phone)}) permanently, with its conversations, messages, notes, tags, custom field values and form responses. Deals, broadcast recipients and flow runs are kept without the contact. This cannot be undone.`,
    details: contact,
  };

  const refusal = requireConfirm(args.confirm, preview);
  if (refusal) return refusal;

  // The name OR the phone identifies the contact (the name may be
  // empty). Pass the one that matched, or the label so the gate refuses.
  const expected = args.expected_name?.trim();
  const matched = [contact.name, contact.phone].find(
    (value) =>
      value !== null && value.trim() !== '' && value.trim() === expected
  );
  const gate = requireDeleteConfirm(args, matched ?? label, preview);
  if (gate) return gate;

  return jsonResult(await client.deleteContact(args.id));
}

export const contactsTools: ToolDefinition[] = [
  defineTool({
    name: 'add_contact_tags',
    toolset: 'contacts',
    category: 'write',
    title: 'Add tags to contact',
    description:
      'Add tags to a contact by name, keeping the tags it already has (update_contact replaces them all instead). Tags that do not exist in the account are created. Returns the contact with all its tags.',
    inputSchema: {
      id: contactId,
      tags: z
        .array(z.string().min(1).max(100))
        .min(1)
        .max(50)
        .describe('Tag names to add.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, tags }) =>
      jsonResult(await client.addContactTags(id, tags)),
  }),

  defineTool({
    name: 'remove_contact_tag',
    toolset: 'contacts',
    category: 'write',
    title: 'Remove tag from contact',
    description:
      'Remove one tag from a contact, by tag id or name (see list_tags). A tag the account does not have is an error; a tag the contact does not have returns removed=false.',
    inputSchema: {
      id: contactId,
      tag: z.string().min(1).describe('Tag id or name (case-insensitive).'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, tag }) =>
      jsonResult(await client.removeContactTag(id, tag)),
  }),

  defineTool({
    name: 'set_contact_consent',
    toolset: 'contacts',
    category: 'write',
    title: 'Set contact marketing consent',
    description:
      'Opt a contact in or out of marketing, like the dashboard toggle; recorded in the consent trail with source "api". Opted-out contacts never receive marketing broadcasts. Only do this on the contact’s own request.',
    inputSchema: {
      id: contactId,
      status: z
        .enum(['opted_in', 'opted_out'])
        .describe('The new consent state.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, status }) =>
      jsonResult(await client.updateContact(id, { consent: { status } })),
  }),

  defineTool({
    name: 'delete_contact',
    toolset: 'contacts',
    category: 'delete',
    title: 'Delete contact',
    description:
      'Permanently delete a contact, with its conversations, messages, notes, tags, custom field values and form responses (deals, broadcast recipients and flow runs are kept without it). Read the contact with get_contact first. Without confirm=true it changes nothing and returns a summary: show it to the user, get approval, then call again with confirm=true and expected_name set to the contact’s exact name (or its phone, if it has no name). The result counts what was deleted.',
    inputSchema: {
      id: contactId,
      expected_name: expectedNameField,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: deleteContact,
  }),
];
