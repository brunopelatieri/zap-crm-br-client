// ============================================================
// Form tools — toolset `forms` (SPEC 090 F4).
//
// Reading needs no opt-in. Building a form (create, edit, blocks,
// publish, unpublish, archive, restore, duplicate) is `config`
// (ZAPCRM_ENABLE_CONFIG); a link is `write` (ZAPCRM_ENABLE_WRITES);
// deleting a form or its responses is `delete` (ZAPCRM_ENABLE_DELETES).
//
// Gates (M-4): `publish_form` puts a page on the air, so it needs
// confirm=true — without it the tool asks the server for a dry run and
// returns the form and any validation issues as the summary.
// `update_form` and `update_form_fields` on a PUBLISHED form need
// confirm=true too (Q-18): they read the form first and, without
// confirm, return what would change; a draft is edited freely. The two
// deletions read the form first and need confirm=true plus
// expected_name equal to the FORM's current name.
//
// The schema of the bodies is also a resource (`zapcrm://forms/schema`),
// registered with `get_form_schema`, so a host can attach it as context
// without a tool call.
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

export const FORM_SCHEMA_RESOURCE_URI = 'zapcrm://forms/schema';

const formId = z.string().describe('Form id (see list_forms).');
const dryRun = z
  .boolean()
  .optional()
  .describe(
    'true = validate and check the current state without saving anything; the result says valid/issues and what would be written.'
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

interface FormSummary {
  id: string;
  name: string;
  slug: string | null;
  status: string | null;
}

function summaryOf(data: unknown, id: string): FormSummary {
  const f = (data ?? {}) as Record<string, unknown>;
  return {
    id,
    name: typeof f.name === 'string' ? f.name : '',
    slug: typeof f.slug === 'string' ? f.slug : null,
    status: typeof f.status === 'string' ? f.status : null,
  };
}

/** Only the keys the caller actually passed (undefined = untouched). */
function definedOnly(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  );
}

/**
 * Gate for editing a form that is not a draft (Q-18): a published form
 * is filled by the public at /f/<slug> right now. Unknown status counts
 * as published; an archived one is refused by the server anyway.
 */
async function liveFormGate(
  client: WacrmClient,
  args: { id: string; dry_run?: boolean; confirm?: boolean },
  changes: Record<string, unknown>,
  consequence: string
): Promise<CallToolResult | null> {
  if (args.dry_run === true || args.confirm === true) return null;
  const data = (await client.getForm(args.id)).data as Record<string, unknown>;
  const form = summaryOf(data, args.id);
  if (form.status === 'draft' || form.status === 'archived') return null;
  return requireLiveEditConfirm(args, {
    what: `form ${quoted(form.name)} (/f/${quoted(form.slug)})`,
    state: form.status === 'published' ? 'PUBLISHED' : quoted(form.status),
    consequence,
    current: {
      ...form,
      fields: Array.isArray(data?.fields) ? data.fields.length : null,
    },
    changes,
  });
}

async function publishForm(
  client: WacrmClient,
  args: { id: string; confirm?: boolean }
): Promise<CallToolResult> {
  if (args.confirm !== true) {
    // The summary is the server's own verdict: a dry-run publish says
    // whether it would pass and, if not, why.
    const form = summaryOf((await client.getForm(args.id)).data, args.id);
    if (form.status !== 'draft') {
      return errorResult(
        `Not executed: form ${quoted(form.name)} is ${form.status ?? 'unknown'}; only a draft can be published. Nothing was changed.`
      );
    }
    const check = (await client.transitionForm(args.id, 'publish', true))
      .data as { valid?: unknown; issues?: unknown };
    const preview: Preview = {
      action: `Publish form ${quoted(form.name)}: its public page ${quoted(`/f/${form.slug ?? '?'}`)} starts accepting responses.`,
      details: {
        form,
        would_pass_validation: check?.valid === true,
        issues: check?.issues ?? [],
      },
    };
    return requireConfirm(args.confirm, preview)!;
  }
  return jsonResult(await client.transitionForm(args.id, 'publish'));
}

async function deleteForm(
  client: WacrmClient,
  args: { id: string; expected_name?: string; confirm?: boolean }
): Promise<CallToolResult> {
  const form = summaryOf((await client.getForm(args.id)).data, args.id);
  const preview: Preview = {
    action: `Delete form ${quoted(form.name)} permanently. Only a form that is not published and has no responses can be deleted. This cannot be undone.`,
    details: form,
  };
  const gate = requireDeleteConfirm(args, form.name, preview);
  if (gate) return gate;
  return jsonResult(await client.deleteForm(args.id));
}

async function deleteFormResponses(
  client: WacrmClient,
  args: {
    id: string;
    ids?: string[];
    all?: boolean;
    expected_name?: string;
    confirm?: boolean;
  }
): Promise<CallToolResult> {
  const hasIds = args.ids !== undefined;
  if (hasIds === (args.all === true)) {
    return errorResult(
      'Pass either ids (1 to 500 response ids) or all=true, not both and not neither. Nothing was changed.'
    );
  }
  const form = summaryOf((await client.getForm(args.id)).data, args.id);
  const what = hasIds ? `${args.ids!.length} response(s)` : 'ALL responses';
  const preview: Preview = {
    action: `Erase ${what} of form ${quoted(form.name)}, with their uploaded files. The monthly response counter does not go back. This cannot be undone.`,
    details: { form, ...(hasIds ? { ids: args.ids } : { all: true }) },
  };
  const gate = requireDeleteConfirm(args, form.name, preview);
  if (gate) return gate;
  return jsonResult(
    await client.deleteFormResponses(
      args.id,
      hasIds ? { ids: args.ids! } : { all: true }
    )
  );
}

const transition = (
  name: 'unpublish_form' | 'archive_form' | 'restore_form',
  to: 'unpublish' | 'archive' | 'restore',
  title: string,
  description: string
): ToolDefinition =>
  defineTool({
    name,
    toolset: 'forms',
    category: 'config',
    title,
    description,
    inputSchema: { id: formId, dry_run: dryRun },
    annotations: OPEN_WORLD,
    run: async (client, { id, dry_run }) =>
      jsonResult(await client.transitionForm(id, to, dry_run)),
  });

const getFormSchemaTool = defineTool({
  name: 'get_form_schema',
  toolset: 'forms',
  category: 'read',
  title: 'Get form JSON Schema',
  description: `JSON Schema of the create/update/fields bodies and of each block type, with a valid example per type and the publish rules. Read it before create_form, update_form or update_form_fields. Also available as the resource ${FORM_SCHEMA_RESOURCE_URI}.`,
  inputSchema: {},
  annotations: OPEN_WORLD,
  run: async (client) => jsonResult(await client.getFormSchema()),
});

/** `get_form_schema` plus the same document as an MCP resource. */
const formSchemaToolAndResource: ToolDefinition = {
  ...getFormSchemaTool,
  register(server, client) {
    getFormSchemaTool.register(server, client);
    server.registerResource(
      'form-schema',
      FORM_SCHEMA_RESOURCE_URI,
      {
        title: 'ZAP CRM BR form JSON Schema',
        description:
          'Bodies of the form endpoints and one schema per block type.',
        mimeType: 'application/json',
      },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify((await client.getFormSchema()).data, null, 2),
          },
        ],
      })
    );
  },
};

export const formsTools: ToolDefinition[] = [
  defineTool({
    name: 'list_forms',
    toolset: 'forms',
    category: 'read',
    title: 'List forms',
    description:
      'List the account’s capture forms, newest first, with status (draft, published, archived) and response counters.',
    inputSchema: {
      ...pageArgs,
      status: z
        .enum(['draft', 'published', 'archived'])
        .optional()
        .describe('Only forms in this state.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, args) => jsonResult(await client.listForms(args)),
  }),

  defineTool({
    name: 'get_form',
    toolset: 'forms',
    category: 'read',
    title: 'Get form',
    description:
      'Read one form: settings, theme, scoring bands and its ordered blocks (fields, each with its id, key and type).',
    inputSchema: { id: formId },
    annotations: OPEN_WORLD,
    run: async (client, { id }) => jsonResult(await client.getForm(id)),
  }),

  formSchemaToolAndResource,

  defineTool({
    name: 'list_form_responses',
    toolset: 'forms',
    category: 'read',
    title: 'List form responses',
    description:
      'List the responses of a form, newest first, with answers (by block key), score, band and contact.',
    inputSchema: {
      id: formId,
      ...pageArgs,
      status: z
        .string()
        .optional()
        .describe('Comma list of partial, completed, abandoned.'),
      band: z.string().optional().describe('Scoring band key.'),
      since: z
        .string()
        .optional()
        .describe('ISO 8601: responses started at or after it.'),
      contact_id: z.string().optional().describe('Only this contact.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, ...query }) =>
      jsonResult(await client.listFormResponses(id, query)),
  }),

  defineTool({
    name: 'get_form_response',
    toolset: 'forms',
    category: 'read',
    title: 'Get form response',
    description:
      'Read one response. Uploaded files come with a download URL valid for 10 minutes: do not store or share it.',
    inputSchema: {
      id: formId,
      response_id: z.string().describe('Response id.'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, response_id }) =>
      jsonResult(await client.getFormResponse(id, response_id)),
  }),

  defineTool({
    name: 'create_form',
    toolset: 'forms',
    category: 'config',
    title: 'Create form (draft)',
    description:
      'Create a form from a template. It is always a DRAFT (not on the air): add blocks with update_form_fields and put it live with publish_form. Counts in the plan’s form quota.',
    inputSchema: {
      template: z
        .enum(['blank', 'lead_capture', 'satisfaction', 'event_signup'])
        .optional()
        .describe('Starting template (default blank, no blocks).'),
      locale: z.enum(['pt-BR', 'en']).optional(),
      name: z.string().max(120).optional(),
      dry_run: dryRun,
    },
    annotations: OPEN_WORLD,
    run: async (client, { dry_run, ...body }) =>
      jsonResult(await client.createForm(definedOnly(body), dry_run)),
  }),

  defineTool({
    name: 'update_form',
    toolset: 'forms',
    category: 'config',
    confirmation: 'confirm',
    title: 'Edit form',
    description:
      'Change a form’s name, slug, locale, description, theme, settings, scoring bands or AI offer. Only the arguments passed change. A published form is validated like a publish, and editing it needs confirm=true: without it nothing changes and the tool returns what would change — show it to the user, get approval, then call again with confirm=true. A draft needs no confirm; an archived one cannot be edited. Shapes: get_form_schema ($defs.update). Logos and images can only be uploaded in the dashboard.',
    inputSchema: {
      id: formId,
      name: z.string().min(1).max(120).optional(),
      slug: z.string().optional().describe('Public address /f/<slug>.'),
      locale: z.enum(['pt-BR', 'en']).optional(),
      description: z.string().nullable().optional(),
      theme: looseObject.optional(),
      settings: looseObject.optional(),
      scoring: looseObject.optional(),
      portal_visibility: z
        .enum(['none', 'fill', 'responses', 'both'])
        .optional(),
      ai_offerable: z.boolean().optional(),
      ai_offer_hint: z.string().max(300).nullable().optional(),
      dry_run: dryRun,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, dry_run, confirm, ...changes }) => {
      const body = definedOnly(changes);
      if (Object.keys(body).length === 0) {
        return errorResult('Nothing to update: pass at least one field.');
      }
      const gate = await liveFormGate(
        client,
        { id, dry_run, confirm },
        body,
        'whoever opens the public form sees the change at once'
      );
      if (gate) return gate;
      return jsonResult(await client.updateForm(id, body, dry_run));
    },
  }),

  defineTool({
    name: 'update_form_fields',
    toolset: 'forms',
    category: 'config',
    confirmation: 'confirm',
    title: 'Replace form blocks',
    description:
      'Replace the FULL ordered list of blocks of a form. Keep a block by sending its id (from get_form); omit the id to create one; a block left out is removed. Each block follows get_form_schema ($defs.fields.<type>). A draft accepts incomplete blocks; a published form is validated, and replacing its blocks needs confirm=true: without it nothing changes and the tool returns what would change — show it to the user, get approval, then call again with confirm=true. A draft needs no confirm. Use dry_run=true first to see the issues.',
    inputSchema: {
      id: formId,
      fields: z
        .array(looseObject)
        .max(100)
        .describe('The full ordered list of blocks.'),
      dry_run: dryRun,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, fields, dry_run, confirm }) => {
      const gate = await liveFormGate(
        client,
        { id, dry_run, confirm },
        { fields },
        'the public form changes at once, and a block left out is removed'
      );
      if (gate) return gate;
      return jsonResult(await client.replaceFormFields(id, fields, dry_run));
    },
  }),

  defineTool({
    name: 'publish_form',
    toolset: 'forms',
    category: 'config',
    confirmation: 'confirm',
    title: 'Publish form',
    description:
      'Put a draft form on the air (its public page starts accepting responses). Without confirm=true it changes nothing: it checks the form with the server and returns a summary with any validation issues — show it to the user, get approval, then call again with confirm=true.',
    inputSchema: { id: formId, confirm: confirmField },
    annotations: OPEN_WORLD,
    run: publishForm,
  }),

  transition(
    'unpublish_form',
    'unpublish',
    'Unpublish form',
    'Take a published form off the air (back to draft). Responses are kept.'
  ),
  transition(
    'archive_form',
    'archive',
    'Archive form',
    'Archive a draft or published form. It leaves the plan’s form quota; responses and files are kept.'
  ),
  transition(
    'restore_form',
    'restore',
    'Restore form',
    'Bring an archived form back as a draft. It counts in the plan’s form quota again.'
  ),

  defineTool({
    name: 'duplicate_form',
    toolset: 'forms',
    category: 'config',
    title: 'Duplicate form',
    description:
      'Copy a form as a new draft with a new slug and no responses. Counts in the plan’s form quota.',
    inputSchema: {
      id: formId,
      name: z
        .string()
        .max(120)
        .optional()
        .describe('Name of the copy (default "<name> (copy)").'),
      dry_run: dryRun,
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, name, dry_run }) =>
      jsonResult(
        await client.duplicateForm(id, definedOnly({ name }), dry_run)
      ),
  }),

  defineTool({
    name: 'create_form_link',
    toolset: 'forms',
    category: 'write',
    title: 'Create form link',
    description:
      'Get the link of a PUBLISHED form. With contact_id: a personal link that identifies the contact (no phone asked) and expires after ttl_days. Without it: the generic public link. The link only generates a URL; sending it is up to you.',
    inputSchema: {
      id: formId,
      contact_id: z
        .string()
        .optional()
        .describe('Contact id for a personal link; omit for the generic one.'),
      source: z
        .enum([
          'link',
          'inbox',
          'broadcast',
          'automation',
          'flow',
          'portal',
          'ai',
          'api',
          'embed',
        ])
        .optional()
        .describe('Recorded as the response source (default api).'),
      ttl_days: z
        .number()
        .int()
        .min(1)
        .max(365)
        .optional()
        .describe('Personal link lifetime (default: the form setting).'),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, ...body }) =>
      jsonResult(await client.createFormLink(id, definedOnly(body))),
  }),

  defineTool({
    name: 'delete_form',
    toolset: 'forms',
    category: 'delete',
    title: 'Delete form',
    description:
      'Permanently delete a form that is not published and has no responses (erase them first with delete_form_responses). Without confirm=true it changes nothing and returns a summary: show it to the user, get approval, then call again with confirm=true and expected_name set to the form’s exact name (from get_form).',
    inputSchema: {
      id: formId,
      expected_name: expectedNameField,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: deleteForm,
  }),

  defineTool({
    name: 'delete_form_responses',
    toolset: 'forms',
    category: 'delete',
    title: 'Erase form responses',
    description:
      'Permanently erase responses of a form, with their uploaded files: pass ids (1 to 500) or all=true. Without confirm=true it changes nothing and returns a summary: show it to the user, get approval, then call again with confirm=true and expected_name set to the FORM’s exact name (from get_form).',
    inputSchema: {
      id: formId,
      ids: z
        .array(z.string())
        .min(1)
        .max(500)
        .optional()
        .describe('Response ids to erase.'),
      all: z.boolean().optional().describe('true = erase every response.'),
      expected_name: expectedNameField,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: deleteFormResponses,
  }),
];
