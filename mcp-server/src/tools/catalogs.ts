// ============================================================
// Account catalogues — read-only, scope `account:read` (SPEC 090 F2).
//
// Templates, tags, custom fields, pipelines and assignable members:
// the ids and names the other tools take as arguments. They serve every
// resource, so they declare every toolset except `core` (P-17): they
// show up as soon as any resource toolset is on, while `core` keeps
// exactly its original tools.
// ============================================================

import { z } from 'zod';
import { NON_CORE_TOOLSETS } from '../toolsets.js';
import { defineTool, type ToolDefinition } from './define.js';
import { jsonResult } from './shared.js';

const OPEN_WORLD = { openWorldHint: true } as const;

export const catalogTools: ToolDefinition[] = [
  defineTool({
    name: 'list_templates',
    toolset: NON_CORE_TOOLSETS,
    category: 'read',
    title: 'List approved templates',
    description:
      'List the account’s approved WhatsApp templates (name, language, category, body, buttons). Pass channel_id to get only the ones that channel can send; a QR-code channel has none.',
    inputSchema: {
      channel_id: z
        .string()
        .optional()
        .describe('Only templates this WhatsApp channel can send.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { channel_id }) =>
      jsonResult(await client.listTemplates({ channel_id })),
  }),

  defineTool({
    name: 'list_tags',
    toolset: NON_CORE_TOOLSETS,
    category: 'read',
    title: 'List tags',
    description: 'List the account’s tags (id, name, color).',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.listTags()),
  }),

  defineTool({
    name: 'list_custom_fields',
    toolset: NON_CORE_TOOLSETS,
    category: 'read',
    title: 'List contact custom fields',
    description:
      'List the contact custom fields of the account (id, name, type, options): the keys update_contact accepts in custom_fields.',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.listCustomFields()),
  }),

  defineTool({
    name: 'list_pipelines',
    toolset: NON_CORE_TOOLSETS,
    category: 'read',
    title: 'List pipelines',
    description:
      'List the account’s sales pipelines with their stages, in order.',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.listPipelines()),
  }),

  defineTool({
    name: 'list_members',
    toolset: NON_CORE_TOOLSETS,
    category: 'read',
    title: 'List assignable members',
    description:
      'List the account members a conversation can be assigned to (user_id, name, role). E-mail addresses are never returned.',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.listMembers()),
  }),
];
