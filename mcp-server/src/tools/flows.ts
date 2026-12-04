// ============================================================
// Flow tools — toolset `flows` (SPEC 090 F6).
//
// Reading needs no opt-in. Building a flow (create, edit the graph,
// deactivate, activate) is `config` (ZAPCRM_ENABLE_CONFIG); deleting is
// `delete` (ZAPCRM_ENABLE_DELETES).
//
// Gates (M-4): `activate_flow` puts a bot on the air — it starts
// answering customers — so it needs confirm=true; without it the tool
// asks the server for a dry-run activation and returns the flow and any
// validation issues as the summary. `update_flow` on an ACTIVE flow
// needs confirm=true too (Q-18): it reads the flow first and, without
// confirm, returns what would change; a draft or archived flow is edited
// freely. `delete_flow` reads the flow first and needs confirm=true plus
// expected_name equal to its current name.
//
// The schema of the bodies, node types and triggers is also a resource
// (`zapcrm://flows/schema`), registered with `get_flow_schema`, so a host
// can attach it as context without a tool call.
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

export const FLOW_SCHEMA_RESOURCE_URI = 'zapcrm://flows/schema';

const flowId = z.string().describe('Flow id (see list_flows).');
const dryRun = z
  .boolean()
  .optional()
  .describe(
    'true = validate without saving anything; the result says valid/issues and what would be written.'
  );
const pageArgs = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('Page size (default 50).'),
  cursor: z.string().optional().describe('next_cursor from the previous page.'),
};
const looseObject = z.record(z.string(), z.unknown());
const triggerType = z.enum(['keyword', 'first_inbound_message', 'manual']);
const node = z
  .object({
    node_key: z.string().min(1),
    node_type: z.string().min(1),
    config: looseObject,
    position_x: z.number().optional(),
    position_y: z.number().optional(),
  })
  .describe('One node; config follows get_flow_schema ($defs.nodes.<type>).');

interface FlowSummary {
  id: string;
  name: string;
  status: string | null;
  trigger_type: string | null;
  channel_id: string | null;
  node_count: number | null;
}

function summaryOf(data: unknown, id: string): FlowSummary {
  const f = (data ?? {}) as Record<string, unknown>;
  return {
    id,
    name: typeof f.name === 'string' ? f.name : '',
    status: typeof f.status === 'string' ? f.status : null,
    trigger_type: typeof f.trigger_type === 'string' ? f.trigger_type : null,
    channel_id: typeof f.channel_id === 'string' ? f.channel_id : null,
    node_count: Array.isArray(f.nodes) ? f.nodes.length : null,
  };
}

/** Only the keys the caller actually passed (undefined = untouched). */
function definedOnly(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  );
}

/** Statuses in which a flow answers nobody: editing them needs no confirm. */
const FLOW_NOT_LIVE = new Set(['draft', 'archived']);

async function updateFlow(
  client: WacrmClient,
  args: { id: string; dry_run?: boolean; confirm?: boolean } & Record<
    string,
    unknown
  >
): Promise<CallToolResult> {
  const { id, dry_run, confirm, ...changes } = args;
  const body = definedOnly(changes);
  if (Object.keys(body).length === 0) {
    return errorResult('Nothing to update: pass at least one field.');
  }
  if (dry_run !== true && confirm !== true) {
    const flow = summaryOf((await client.getFlow(id)).data, id);
    // Unknown status counts as live.
    const gate = requireLiveEditConfirm(
      { confirm, dry_run },
      flow.status !== null && FLOW_NOT_LIVE.has(flow.status)
        ? null
        : {
            what: `flow ${quoted(flow.name)}`,
            state: flow.status === 'active' ? 'ACTIVE' : quoted(flow.status),
            consequence:
              'the bot answers customers with the new version from their next message',
            current: flow,
            changes: body,
          }
    );
    if (gate) return gate;
  }
  return jsonResult(await client.updateFlow(id, body, dry_run));
}

async function activateFlow(
  client: WacrmClient,
  args: { id: string; confirm?: boolean }
): Promise<CallToolResult> {
  if (args.confirm !== true) {
    // The summary is the server's own verdict: a dry-run activation says
    // whether it would pass and, if not, why.
    const flow = summaryOf((await client.getFlow(args.id)).data, args.id);
    const check = (await client.setFlowActive(args.id, true, true)).data as {
      valid?: unknown;
      issues?: unknown;
    };
    const preview: Preview = {
      action: `Activate flow ${quoted(flow.name)}: from now on it answers customers automatically whenever its trigger (${quoted(flow.trigger_type)}) matches${flow.channel_id ? ' on its channel' : ' on every number'}.`,
      details: {
        flow,
        would_pass_validation: check?.valid === true,
        issues: check?.issues ?? [],
      },
    };
    return requireConfirm(args.confirm, preview)!;
  }
  return jsonResult(await client.setFlowActive(args.id, true));
}

async function deleteFlow(
  client: WacrmClient,
  args: { id: string; expected_name?: string; confirm?: boolean }
): Promise<CallToolResult> {
  const flow = summaryOf((await client.getFlow(args.id)).data, args.id);
  const preview: Preview = {
    action: `Delete flow ${quoted(flow.name)} permanently, with its nodes and run history. Runs in progress end immediately. This cannot be undone.`,
    details: flow,
  };
  const gate = requireDeleteConfirm(args, flow.name, preview);
  if (gate) return gate;
  return jsonResult(await client.deleteFlow(args.id));
}

const getFlowSchemaTool = defineTool({
  name: 'get_flow_schema',
  toolset: 'flows',
  category: 'read',
  title: 'Get flow JSON Schema',
  description: `JSON Schema of the create/update bodies, of each node type (config, with a valid example) and of each trigger type, plus the activation rules. Read it before create_flow or update_flow. Also available as the resource ${FLOW_SCHEMA_RESOURCE_URI}.`,
  inputSchema: {},
  annotations: OPEN_WORLD,
  run: async (client) => jsonResult(await client.getFlowSchema()),
});

/** `get_flow_schema` plus the same document as an MCP resource. */
const flowSchemaToolAndResource: ToolDefinition = {
  ...getFlowSchemaTool,
  register(server, client) {
    getFlowSchemaTool.register(server, client);
    server.registerResource(
      'flow-schema',
      FLOW_SCHEMA_RESOURCE_URI,
      {
        title: 'ZAP CRM BR flow JSON Schema',
        description:
          'Bodies of the flow endpoints, one schema per node type and per trigger type.',
        mimeType: 'application/json',
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify((await client.getFlowSchema()).data, null, 2),
          },
        ],
      })
    );
  },
};

export const flowsTools: ToolDefinition[] = [
  defineTool({
    name: 'list_flows',
    toolset: 'flows',
    category: 'read',
    title: 'List flows',
    description:
      'List the account’s chatbot flows, newest first, with status (draft, active, archived) and trigger.',
    inputSchema: {
      ...pageArgs,
      status: z
        .enum(['draft', 'active', 'archived'])
        .optional()
        .describe('Only flows in this state.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, args) => jsonResult(await client.listFlows(args)),
  }),

  defineTool({
    name: 'get_flow',
    toolset: 'flows',
    category: 'read',
    title: 'Get flow',
    description:
      'Read one flow: trigger, entry node, fallback policy, channel scope and its nodes (node_key, node_type, config).',
    inputSchema: { id: flowId },
    annotations: OPEN_WORLD,
    run: async (client, { id }) => jsonResult(await client.getFlow(id)),
  }),

  defineTool({
    name: 'list_flow_runs',
    toolset: 'flows',
    category: 'read',
    title: 'List flow runs',
    description:
      'List the runs of a flow, newest first: status, current node, start/end and end reason. Each run has contact_id only (read the contact with get_contact if needed); the customer’s typed answers are not included.',
    inputSchema: { id: flowId, ...pageArgs },
    annotations: OPEN_WORLD,
    run: async (client, { id, ...query }) =>
      jsonResult(await client.listFlowRuns(id, query)),
  }),

  defineTool({
    name: 'list_flow_templates',
    toolset: 'flows',
    category: 'read',
    title: 'List flow templates',
    description:
      'List the ready-made flow templates (slug, name, description, trigger, node count). Clone one with create_flow template_slug.',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.listFlowTemplates()),
  }),

  flowSchemaToolAndResource,

  defineTool({
    name: 'create_flow',
    toolset: 'flows',
    category: 'config',
    title: 'Create flow (draft)',
    description:
      'Create a flow, empty (name required) or cloned from a template (template_slug). It is always a DRAFT (does not answer anyone): build the graph with update_flow and turn it on with activate_flow.',
    inputSchema: {
      name: z.string().min(1).optional(),
      description: z.string().nullable().optional(),
      trigger_type: triggerType.optional(),
      trigger_config: looseObject
        .optional()
        .describe('Shape per trigger_type: get_flow_schema ($defs.triggers).'),
      template_slug: z
        .string()
        .optional()
        .describe('Template to clone (see list_flow_templates).'),
      channel_id: z
        .string()
        .nullable()
        .optional()
        .describe('Only this WhatsApp number triggers it; omit/null = all.'),
      dry_run: dryRun,
    },
    annotations: OPEN_WORLD,
    run: async (client, { dry_run, ...body }) => {
      const payload = definedOnly(body);
      if (!payload.name && !payload.template_slug) {
        return errorResult(
          'Pass a name (empty flow) or a template_slug (clone). Nothing was changed.'
        );
      }
      return jsonResult(await client.createFlow(payload, dry_run));
    },
  }),

  defineTool({
    name: 'update_flow',
    toolset: 'flows',
    category: 'config',
    confirmation: 'confirm',
    title: 'Edit flow',
    description:
      'Change a flow’s name, description, trigger, entry node, fallback policy, channel scope and/or REPLACE its whole graph (nodes). Only the arguments passed change; nodes, when passed, must be the full list. A draft accepts an incomplete graph; an ACTIVE flow is validated and refused if the result could not be activated, and editing it needs confirm=true: without it nothing changes and the tool returns what would change — show it to the user, get approval, then call again with confirm=true. A draft needs no confirm. Shapes: get_flow_schema. Use dry_run=true first.',
    inputSchema: {
      id: flowId,
      name: z.string().min(1).optional(),
      description: z.string().nullable().optional(),
      trigger_type: triggerType.optional(),
      trigger_config: looseObject.optional(),
      entry_node_id: z
        .string()
        .nullable()
        .optional()
        .describe('node_key of the entry node (usually the start node).'),
      fallback_policy: looseObject.optional(),
      channel_id: z.string().nullable().optional(),
      nodes: z.array(node).optional().describe('The FULL graph.'),
      dry_run: dryRun,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: updateFlow,
  }),

  defineTool({
    name: 'activate_flow',
    toolset: 'flows',
    category: 'config',
    confirmation: 'confirm',
    title: 'Activate flow',
    description:
      'Turn a flow on: it starts answering customers automatically. Without confirm=true it changes nothing: it checks the flow with the server and returns a summary with any validation issues — show it to the user, get approval, then call again with confirm=true.',
    inputSchema: { id: flowId, confirm: confirmField },
    annotations: OPEN_WORLD,
    run: activateFlow,
  }),

  defineTool({
    name: 'deactivate_flow',
    toolset: 'flows',
    category: 'config',
    title: 'Deactivate flow',
    description:
      'Turn a flow off (back to draft): no new run starts; runs in progress finish or time out.',
    inputSchema: { id: flowId, dry_run: dryRun },
    annotations: OPEN_WORLD,
    run: async (client, { id, dry_run }) =>
      jsonResult(await client.setFlowActive(id, false, dry_run)),
  }),

  defineTool({
    name: 'delete_flow',
    toolset: 'flows',
    category: 'delete',
    title: 'Delete flow',
    description:
      'Permanently delete a flow with its nodes and run history; runs in progress end immediately. Without confirm=true it changes nothing and returns a summary: show it to the user, get approval, then call again with confirm=true and expected_name set to the flow’s exact name (from get_flow).',
    inputSchema: {
      id: flowId,
      expected_name: expectedNameField,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: deleteFlow,
  }),
];
