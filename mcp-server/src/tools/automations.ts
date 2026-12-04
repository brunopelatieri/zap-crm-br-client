// ============================================================
// Automation tools — toolset `automations` (SPEC 090 F5).
//
// Reading needs no opt-in. Building an automation (create, edit,
// duplicate, activate, deactivate) is `config` (ZAPCRM_ENABLE_CONFIG);
// deleting is `delete` (ZAPCRM_ENABLE_DELETES).
//
// Gates (M-4): an automation is always created INACTIVE. `activate_automation`
// puts it on the air — it starts messaging customers on its trigger — so
// it needs confirm=true; without it the tool asks the server for a dry-run
// activation and returns the automation and any validation issues as the
// summary. `update_automation` on an automation that is ACTIVE needs
// confirm=true too (Q-18): it reads the automation first and, without
// confirm, returns what would change; an inactive one is edited freely.
// `delete_automation` reads the automation first and needs
// confirm=true plus expected_name equal to its current name.
//
// The schema of the bodies is also a resource (`zapcrm://automations/schema`),
// registered with `get_automation_schema`, so a host can attach it as
// context without a tool call.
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

export const AUTOMATION_SCHEMA_RESOURCE_URI = 'zapcrm://automations/schema';

const automationId = z
  .string()
  .describe('Automation id (see list_automations).');
const dryRun = z
  .boolean()
  .optional()
  .describe(
    'true = validate without saving anything; the result says valid/issues and what would be written.'
  );
const looseObject = z.record(z.string(), z.unknown());
const steps = z
  .array(looseObject)
  .max(100)
  .describe(
    'Ordered steps: { step_type, step_config, branches? } (branches { yes, no } only on "condition"). Shapes: get_automation_schema ($defs.steps). Step ids are not accepted.'
  );

interface AutomationSummary {
  id: string;
  name: string;
  is_active: boolean | null;
  trigger_type: string | null;
  channel_id: string | null;
  steps: number;
}

function summaryOf(data: unknown, id: string): AutomationSummary {
  const a = (data ?? {}) as Record<string, unknown>;
  return {
    id,
    name: typeof a.name === 'string' ? a.name : '',
    is_active: typeof a.is_active === 'boolean' ? a.is_active : null,
    trigger_type: typeof a.trigger_type === 'string' ? a.trigger_type : null,
    channel_id: typeof a.channel_id === 'string' ? a.channel_id : null,
    steps: Array.isArray(a.steps) ? a.steps.length : 0,
  };
}

/** Only the keys the caller actually passed (undefined = untouched). */
function definedOnly(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  );
}

async function activateAutomation(
  client: WacrmClient,
  args: { id: string; confirm?: boolean }
): Promise<CallToolResult> {
  if (args.confirm !== true) {
    // The summary is the server's own verdict: a dry-run activation says
    // whether it would pass and, if not, why.
    const automation = summaryOf(
      (await client.getAutomation(args.id)).data,
      args.id
    );
    if (automation.is_active === true) {
      return errorResult(
        `Automation ${quoted(automation.name)} is already active. Nothing was changed.`
      );
    }
    const check = (await client.setAutomationActive(args.id, true, true))
      .data as { valid?: unknown; issues?: unknown };
    const preview: Preview = {
      action: `Activate automation ${quoted(automation.name)}: from now on it runs its ${automation.steps} step(s) for customers whenever its trigger (${quoted(automation.trigger_type)}) fires${automation.channel_id ? ' on its channel' : ' on every number'}.`,
      details: {
        automation,
        would_pass_validation: check?.valid === true,
        issues: check?.issues ?? [],
      },
    };
    return requireConfirm(args.confirm, preview)!;
  }
  return jsonResult(await client.setAutomationActive(args.id, true));
}

async function updateAutomation(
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
    const automation = summaryOf((await client.getAutomation(id)).data, id);
    // Unknown counts as active: only a known-inactive one skips the gate.
    const gate = requireLiveEditConfirm(
      { confirm, dry_run },
      automation.is_active === false
        ? null
        : {
            what: `automation ${quoted(automation.name)}`,
            state: 'ACTIVE',
            consequence:
              'the change applies at once to every customer its trigger reaches',
            current: automation,
            changes: body,
          }
    );
    if (gate) return gate;
  }
  return jsonResult(await client.updateAutomation(id, body, dry_run));
}

async function deleteAutomation(
  client: WacrmClient,
  args: { id: string; expected_name?: string; confirm?: boolean }
): Promise<CallToolResult> {
  const automation = summaryOf(
    (await client.getAutomation(args.id)).data,
    args.id
  );
  const preview: Preview = {
    action: `Delete automation ${quoted(automation.name)} permanently, with its steps. This cannot be undone.`,
    details: automation,
  };
  const gate = requireDeleteConfirm(args, automation.name, preview);
  if (gate) return gate;
  return jsonResult(await client.deleteAutomation(args.id));
}

const getAutomationSchemaTool = defineTool({
  name: 'get_automation_schema',
  toolset: 'automations',
  category: 'read',
  title: 'Get automation JSON Schema',
  description: `JSON Schema of the create/update bodies, of each trigger_config and each step_config (with a valid example per type), the starting templates and the activation rules. Read it before create_automation or update_automation. Also available as the resource ${AUTOMATION_SCHEMA_RESOURCE_URI}.`,
  inputSchema: {},
  annotations: OPEN_WORLD,
  run: async (client) => jsonResult(await client.getAutomationSchema()),
});

/** `get_automation_schema` plus the same document as an MCP resource. */
const automationSchemaToolAndResource: ToolDefinition = {
  ...getAutomationSchemaTool,
  register(server, client) {
    getAutomationSchemaTool.register(server, client);
    server.registerResource(
      'automation-schema',
      AUTOMATION_SCHEMA_RESOURCE_URI,
      {
        title: 'ZAP CRM BR automation JSON Schema',
        description:
          'Bodies of the automation endpoints, one schema per trigger and per step type.',
        mimeType: 'application/json',
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(
              (await client.getAutomationSchema()).data,
              null,
              2
            ),
          },
        ],
      })
    );
  },
};

const definitionArgs = {
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).nullable().optional(),
  trigger_type: z
    .string()
    .optional()
    .describe('One of the trigger types in get_automation_schema.'),
  trigger_config: looseObject
    .optional()
    .describe('Shape by trigger_type: get_automation_schema ($defs.triggers).'),
  channel_id: z
    .string()
    .nullable()
    .optional()
    .describe('Run only on this channel of the account; null = every channel.'),
  steps: steps.optional(),
};

export const automationsTools: ToolDefinition[] = [
  defineTool({
    name: 'list_automations',
    toolset: 'automations',
    category: 'read',
    title: 'List automations',
    description:
      'List the account’s no-code automations (trigger → steps), newest first, with whether each is active.',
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
      is_active: z
        .boolean()
        .optional()
        .describe('Only active (true) or inactive (false) automations.'),
      trigger_type: z.string().optional().describe('Only this trigger type.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { is_active, ...query }) =>
      jsonResult(
        await client.listAutomations({
          ...query,
          is_active: is_active === undefined ? undefined : String(is_active),
        })
      ),
  }),

  defineTool({
    name: 'get_automation',
    toolset: 'automations',
    category: 'read',
    title: 'Get automation',
    description:
      'Read one automation: trigger, channel scope, whether it is active, and its step tree (conditions carry branches.yes / branches.no).',
    inputSchema: { id: automationId },
    annotations: OPEN_WORLD,
    run: async (client, { id }) => jsonResult(await client.getAutomation(id)),
  }),

  automationSchemaToolAndResource,

  defineTool({
    name: 'create_automation',
    toolset: 'automations',
    category: 'config',
    title: 'Create automation (inactive)',
    description:
      'Create an automation, from scratch (name and trigger_type required) or from a template. It is always INACTIVE (does nothing until activate_automation). Ids of tags, pipelines, stages, members and channels must be of the account (catalog tools). Shapes: get_automation_schema. Use dry_run=true first.',
    inputSchema: {
      ...definitionArgs,
      template: z
        .string()
        .optional()
        .describe(
          'Starting template slug (get_automation_schema `templates`); fills what was not passed.'
        ),
      dry_run: dryRun,
    },
    annotations: OPEN_WORLD,
    run: async (client, { dry_run, ...body }) =>
      jsonResult(await client.createAutomation(definedOnly(body), dry_run)),
  }),

  defineTool({
    name: 'update_automation',
    toolset: 'automations',
    category: 'config',
    confirmation: 'confirm',
    title: 'Edit automation',
    description:
      'Change an automation’s name, description, trigger, channel scope and/or REPLACE all its steps. Only the arguments passed change; steps, when passed, must be the full list. Does not turn it on or off (use activate_automation / deactivate_automation). An ACTIVE automation is validated and refused if the result could not stay active, and editing it needs confirm=true: without it nothing changes and the tool returns what would change — show it to the user, get approval, then call again with confirm=true. An inactive one needs no confirm. Use dry_run=true first.',
    inputSchema: {
      id: automationId,
      ...definitionArgs,
      dry_run: dryRun,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: updateAutomation,
  }),

  defineTool({
    name: 'duplicate_automation',
    toolset: 'automations',
    category: 'config',
    title: 'Duplicate automation',
    description:
      'Copy an automation as a new INACTIVE one named "<name> (Copy)", with the same trigger, steps and channel_id (channel scope) as the original.',
    inputSchema: { id: automationId, dry_run: dryRun },
    annotations: OPEN_WORLD,
    run: async (client, { id, dry_run }) =>
      jsonResult(await client.duplicateAutomation(id, dry_run)),
  }),

  defineTool({
    name: 'activate_automation',
    toolset: 'automations',
    category: 'config',
    confirmation: 'confirm',
    title: 'Activate automation',
    description:
      'Turn an automation on: from then on it messages customers whenever its trigger fires. Without confirm=true it changes nothing: it checks the automation with the server and returns a summary with any validation issues — show it to the user, get approval, then call again with confirm=true.',
    inputSchema: { id: automationId, confirm: confirmField },
    annotations: OPEN_WORLD,
    run: activateAutomation,
  }),

  defineTool({
    name: 'deactivate_automation',
    toolset: 'automations',
    category: 'config',
    title: 'Deactivate automation',
    description:
      'Turn an automation off. Nothing is deleted; activate_automation turns it back on.',
    inputSchema: { id: automationId, dry_run: dryRun },
    annotations: OPEN_WORLD,
    run: async (client, { id, dry_run }) =>
      jsonResult(await client.setAutomationActive(id, false, dry_run)),
  }),

  defineTool({
    name: 'delete_automation',
    toolset: 'automations',
    category: 'delete',
    title: 'Delete automation',
    description:
      'Delete an automation and its steps permanently. Requires confirm=true and expected_name equal to the automation’s current name (read it with get_automation). To only stop it, use deactivate_automation.',
    inputSchema: {
      id: automationId,
      expected_name: expectedNameField,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: deleteAutomation,
  }),
];
