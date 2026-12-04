// ============================================================
// AI agent tools — toolset `agent` (SPEC 090 F3).
//
// Reading needs no opt-in (search_knowledge spends one embedding on the
// account's key, but changes nothing). Editing the agent, its knowledge
// base, its tools and its examples — and test_agent, which spends tokens
// on the account's key — is `config` (ZAPCRM_ENABLE_CONFIG); deleting is
// `delete` (ZAPCRM_ENABLE_DELETES).
//
// Gates (§5.3):
//   - update_agent needs confirm=true only when it turns auto_reply_enabled
//     ON (the agent starts answering customers by itself); without it the
//     tool reads the agent and returns a summary.
//   - update_agent_tools needs confirm=true only when it turns ON a write
//     tool (the agent can then change contacts or deals in auto-reply).
//   - Q-18, editing a live agent: while the agent is answering customers
//     (auto-reply ON and the master switch not OFF; unknown counts as
//     ON), update_agent (prompt, model, handoff, replies per
//     conversation), restore_prompt_version and any update_agent_tools
//     change other than turning tools off need confirm=true too. Turning
//     auto-reply or a tool OFF never does.
//   - Knowledge documents and examples are content the agent consults,
//     not its behaviour: editing them stays without confirm (they are
//     the routine way to feed the agent; deleting still needs it).
//   - delete_knowledge_document reads the document first and needs
//     confirm=true plus expected_name equal to its title.
//   - delete_agent_example needs confirm=true only (an example has no
//     name).
// Provider keys, the provider and the master switch are dashboard-only:
// no tool takes them (M-7, M-8, M-9).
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

const documentId = z
  .string()
  .describe('Knowledge document id (see list_knowledge_documents).');
const exampleId = z.string().describe('Example id (see list_agent_examples).');
const tags = z.array(z.string().max(40)).max(20);
const faqPairs = z
  .array(z.object({ question: z.string(), answer: z.string() }))
  .max(200);
const limit = z
  .number()
  .int()
  .min(1)
  .max(100)
  .optional()
  .describe('Page size (default 50).');
const cursor = z
  .string()
  .optional()
  .describe('next_cursor from the previous page.');

/** Only the keys the caller actually passed (undefined = untouched). */
function definedOnly(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  );
}

interface AgentState {
  model: string | null;
  is_active: boolean | null;
  auto_reply_enabled: boolean | null;
  auto_reply_max_per_conversation: number | null;
  handoff_agent_id: string | null;
}

/** Answering customers by itself right now (unknown counts as yes). */
function isLive(agent: AgentState): boolean {
  return agent.auto_reply_enabled !== false && agent.is_active !== false;
}

const LIVE_AGENT = {
  what: 'the AI agent',
  state: 'answering customers by itself (auto-reply ON)',
};

function agentStateOf(data: unknown): AgentState {
  const a = (data ?? {}) as Record<string, unknown>;
  return {
    model: typeof a.model === 'string' ? a.model : null,
    is_active: typeof a.is_active === 'boolean' ? a.is_active : null,
    auto_reply_enabled:
      typeof a.auto_reply_enabled === 'boolean' ? a.auto_reply_enabled : null,
    auto_reply_max_per_conversation:
      typeof a.auto_reply_max_per_conversation === 'number'
        ? a.auto_reply_max_per_conversation
        : null,
    handoff_agent_id:
      typeof a.handoff_agent_id === 'string' ? a.handoff_agent_id : null,
  };
}

async function updateAgent(
  client: WacrmClient,
  args: {
    system_prompt?: string | null;
    model?: string;
    auto_reply_enabled?: boolean;
    auto_reply_max_per_conversation?: number;
    handoff_agent_id?: string | null;
    confirm?: boolean;
  }
): Promise<CallToolResult> {
  const { confirm, ...changes } = args;
  const body = definedOnly(changes);
  if (Object.keys(body).length === 0) {
    return errorResult('Nothing to update: pass at least one field.');
  }
  // Turning auto-reply OFF is never gated, whatever else changes with it.
  if (confirm !== true && body.auto_reply_enabled !== false) {
    const current = agentStateOf((await client.getAgent()).data);
    if (
      body.auto_reply_enabled === true &&
      current.auto_reply_enabled !== true
    ) {
      const preview: Preview = {
        action:
          'Turn auto-reply ON: the agent starts answering customers on WhatsApp by itself, without a human, ' +
          `up to ${body.auto_reply_max_per_conversation ?? current.auto_reply_max_per_conversation ?? '?'} replies per conversation` +
          (current.is_active === false
            ? ' (the AI master switch is OFF in the dashboard, so nothing is sent until it is turned on there).'
            : '.'),
        details: { current, changes: body },
      };
      return requireConfirm(confirm, preview)!;
    }
    const settings = definedOnly({ ...body, auto_reply_enabled: undefined });
    if (isLive(current) && Object.keys(settings).length > 0) {
      return requireLiveEditConfirm(
        { confirm },
        {
          ...LIVE_AGENT,
          consequence:
            'its next replies to customers on WhatsApp follow the new settings',
          current,
          changes: body,
        }
      )!;
    }
  }
  return jsonResult(await client.updateAgent(body));
}

const TOOL_SETTING = z
  .object({
    enabled: z.boolean().optional(),
    visible_fields: z.array(z.string()).max(200).optional(),
    pipeline_ids: z.array(z.string()).max(200).optional(),
    stage_ids: z.array(z.string()).max(200).optional(),
    tag_ids: z.array(z.string()).max(200).optional(),
    writable_fields: z.array(z.string()).max(200).optional(),
  })
  .strict();

interface ToolState {
  key: string;
  risk: string;
  enabled: boolean;
}

async function updateAgentTools(
  client: WacrmClient,
  args: {
    tools: Record<string, z.infer<typeof TOOL_SETTING>>;
    confirm?: boolean;
  }
): Promise<CallToolResult> {
  if (Object.keys(args.tools).length === 0) {
    return errorResult('Nothing to update: pass at least one tool.');
  }
  if (args.confirm !== true) {
    const current = (await client.getAgentTools()).data as {
      tools?: ToolState[];
    };
    const byKey = new Map((current?.tools ?? []).map((t) => [t.key, t]));
    const turningOn = Object.entries(args.tools)
      .filter(([key, s]) => {
        const t = byKey.get(key);
        return s.enabled === true && t?.risk === 'write' && t.enabled !== true;
      })
      .map(([key]) => key);
    if (turningOn.length > 0) {
      const preview: Preview = {
        action: `Turn ON write tool(s) ${turningOn.map(quoted).join(', ')}: in auto-reply the agent can then change data of the account by itself (contacts, tags, deals, notes), within the allow-lists.`,
        details: { turning_on: turningOn, changes: args.tools },
      };
      return requireConfirm(args.confirm, preview)!;
    }
    // Q-18: anything but turning a tool off changes what a live agent
    // does in its next reply.
    const changing = Object.entries(args.tools).filter(
      ([, s]) => s.enabled !== false
    );
    if (changing.length > 0) {
      const agent = agentStateOf((await client.getAgent()).data);
      if (isLive(agent)) {
        return requireLiveEditConfirm(
          { confirm: args.confirm },
          {
            ...LIVE_AGENT,
            consequence:
              'its next replies use the new tool settings and allow-lists',
            current: { agent, tools: current?.tools ?? [] },
            changes: Object.fromEntries(changing),
          }
        )!;
      }
    }
  }
  return jsonResult(await client.updateAgentTools({ tools: args.tools }));
}

async function restorePromptVersion(
  client: WacrmClient,
  args: { id: string; confirm?: boolean }
): Promise<CallToolResult> {
  if (args.confirm !== true) {
    const agent = agentStateOf((await client.getAgent()).data);
    if (isLive(agent)) {
      return requireLiveEditConfirm(
        { confirm: args.confirm },
        {
          ...LIVE_AGENT,
          consequence:
            'its next replies to customers follow the restored system prompt (show the user that version with list_prompt_versions)',
          current: agent,
          changes: { restore_prompt_version_id: args.id },
        }
      )!;
    }
  }
  return jsonResult(await client.restorePromptVersion(args.id));
}

async function deleteKnowledgeDocument(
  client: WacrmClient,
  args: { id: string; expected_name?: string; confirm?: boolean }
): Promise<CallToolResult> {
  const doc = (await client.getKnowledgeDocument(args.id)).data as Record<
    string,
    unknown
  >;
  const title = typeof doc?.title === 'string' ? doc.title : '';
  const summary = {
    id: args.id,
    title,
    source_type: doc?.source_type ?? null,
    status: doc?.status ?? null,
  };
  const preview: Preview = {
    action: `Delete knowledge document ${quoted(title)} permanently, with its indexed excerpts: the agent stops using it. This cannot be undone.`,
    details: summary,
  };
  const gate = requireDeleteConfirm(args, title, preview);
  if (gate) return gate;
  return jsonResult(await client.deleteKnowledgeDocument(args.id));
}

export const agentTools: ToolDefinition[] = [
  // --- read --------------------------------------------------------
  defineTool({
    name: 'get_agent',
    toolset: 'agent',
    category: 'read',
    title: 'Get AI agent settings',
    description:
      'Read the AI agent: provider, model, system prompt, the master switch (is_active, dashboard-only), auto-reply on/off, replies per conversation and the handoff member. Never returns a key (only has_key).',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.getAgent()),
  }),

  defineTool({
    name: 'list_prompt_versions',
    toolset: 'agent',
    category: 'read',
    title: 'List system prompt versions',
    description:
      'The history of the agent system prompt, newest first (last 50). Use restore_prompt_version to go back to one.',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.listPromptVersions()),
  }),

  defineTool({
    name: 'list_knowledge_documents',
    toolset: 'agent',
    category: 'read',
    title: 'List knowledge documents',
    description:
      'The agent knowledge base, newest first: title, source, indexing status, enabled switch and tags (no text; use get_knowledge_document).',
    inputSchema: { limit, cursor },
    annotations: OPEN_WORLD,
    run: async (client, query) =>
      jsonResult(await client.listKnowledgeDocuments(query)),
  }),

  defineTool({
    name: 'get_knowledge_document',
    toolset: 'agent',
    category: 'read',
    title: 'Get knowledge document',
    description:
      'One knowledge document with its full text (and its question/answer pairs when it is a faq).',
    inputSchema: { id: documentId },
    annotations: OPEN_WORLD,
    run: async (client, { id }) =>
      jsonResult(await client.getKnowledgeDocument(id)),
  }),

  defineTool({
    name: 'search_knowledge',
    toolset: 'agent',
    category: 'read',
    title: 'Test knowledge retrieval',
    description:
      'Run the exact retrieval the agent runs for a customer message and return the ranked excerpts with score and document. Does not call the LLM; may spend one embedding on the account key.',
    inputSchema: {
      query: z
        .string()
        .min(1)
        .max(2000)
        .describe('What a customer would write.'),
      max_distance: z
        .number()
        .min(0)
        .max(2)
        .optional()
        .describe(
          'Distance ceiling for this call only (0–2); default is the agent ceiling.'
        ),
    },
    annotations: OPEN_WORLD,
    run: async (client, body) =>
      jsonResult(await client.searchKnowledge(definedOnly(body))),
  }),

  defineTool({
    name: 'get_agent_tools',
    toolset: 'agent',
    category: 'read',
    title: 'Get agent tools',
    description:
      'The tools the agent may call (each with risk read/write, enabled and its allow-lists) and the account HTTP tools (read-only here, managed in the dashboard).',
    inputSchema: {},
    annotations: OPEN_WORLD,
    run: async (client) => jsonResult(await client.getAgentTools()),
  }),

  defineTool({
    name: 'list_agent_examples',
    toolset: 'agent',
    category: 'read',
    title: 'List agent examples',
    description:
      'Examples of how this business answers (customer message + ideal response). Only approved ones reach a prompt; candidates wait for review.',
    inputSchema: {
      limit,
      cursor,
      status: z.enum(['candidate', 'approved', 'rejected']).optional(),
      source: z.enum(['manual', 'draft_edit', 'handoff_reply']).optional(),
    },
    annotations: OPEN_WORLD,
    run: async (client, query) =>
      jsonResult(await client.listAgentExamples(query)),
  }),

  // --- config ------------------------------------------------------
  defineTool({
    name: 'update_agent',
    toolset: 'agent',
    category: 'config',
    confirmation: 'confirm',
    title: 'Edit AI agent',
    description:
      'Change the system prompt, model, auto-reply on/off, replies per conversation (1–20) and/or the handoff member (null = shared queue). Only the arguments passed change. Changing the prompt records a version. Needs confirm=true when it turns auto_reply_enabled ON, and for any other change while the agent is answering customers (auto-reply ON): without it nothing changes and a summary is returned — show it to the user, get approval, then call again with confirm=true. Turning auto-reply OFF never needs it. Keys, provider and the master switch are dashboard-only. A model the provider does not have is refused (validation_failed on model) and nothing changes; pick an id from the provider (for OpenRouter, its model catalog).',
    inputSchema: {
      system_prompt: z.string().max(20000).nullable().optional(),
      model: z.string().min(1).max(200).optional(),
      auto_reply_enabled: z.boolean().optional(),
      auto_reply_max_per_conversation: z
        .number()
        .int()
        .min(1)
        .max(20)
        .optional(),
      handoff_agent_id: z
        .string()
        .nullable()
        .optional()
        .describe('A member user id (list_members), or null for the queue.'),
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: updateAgent,
  }),

  defineTool({
    name: 'restore_prompt_version',
    toolset: 'agent',
    category: 'config',
    confirmation: 'confirm',
    title: 'Restore system prompt version',
    description:
      'Make an older system prompt (list_prompt_versions) the live one. The restore is recorded as a new version. While the agent is answering customers (auto-reply ON) it needs confirm=true: without it nothing changes and a summary is returned — show it to the user, get approval, then call again with confirm=true.',
    inputSchema: {
      id: z.string().describe('Prompt version id (list_prompt_versions).'),
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: restorePromptVersion,
  }),

  defineTool({
    name: 'test_agent',
    toolset: 'agent',
    category: 'config',
    title: 'Test the AI agent',
    description:
      'Run one turn of the agent on a test conversation (no WhatsApp): returns the reply, the knowledge sources used and the tool calls — write tools are always simulated. Spends tokens on the account provider key. The last message must be from the user.',
    inputSchema: {
      messages: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']),
            content: z.string().min(1).max(4000),
          })
        )
        .min(1)
        .max(50),
    },
    annotations: OPEN_WORLD,
    run: async (client, body) => jsonResult(await client.testAgent(body)),
  }),

  defineTool({
    name: 'create_knowledge_document',
    toolset: 'agent',
    category: 'config',
    title: 'Add knowledge document',
    description:
      'Add a document to the agent knowledge base: source_type "text" (title, content), "faq" (title, pairs) or "url" (url, optional title; the page is fetched by the server). Files are uploaded in the dashboard only. Indexed in the background (status pending → ready).',
    inputSchema: {
      source_type: z.enum(['text', 'faq', 'url']),
      title: z.string().min(1).max(200).optional(),
      content: z.string().optional().describe('source_type text only.'),
      pairs: faqPairs.optional().describe('source_type faq only.'),
      url: z.string().optional().describe('source_type url only (https).'),
      tags: tags.optional(),
    },
    annotations: OPEN_WORLD,
    run: async (client, body) =>
      jsonResult(await client.createKnowledgeDocument(definedOnly(body))),
  }),

  defineTool({
    name: 'update_knowledge_document',
    toolset: 'agent',
    category: 'config',
    title: 'Edit knowledge document',
    description:
      'Change a document title, text (content; pairs on a faq), tags or is_enabled. Only the arguments passed change; a different title or text re-indexes it. is_enabled=false hides it from the agent without deleting.',
    inputSchema: {
      id: documentId,
      title: z.string().min(1).max(200).optional(),
      content: z.string().optional(),
      pairs: faqPairs.optional(),
      tags: tags.optional(),
      is_enabled: z.boolean().optional(),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, ...changes }) => {
      const body = definedOnly(changes);
      if (Object.keys(body).length === 0) {
        return errorResult('Nothing to update: pass at least one field.');
      }
      return jsonResult(await client.updateKnowledgeDocument(id, body));
    },
  }),

  defineTool({
    name: 'reindex_knowledge_document',
    toolset: 'agent',
    category: 'config',
    title: 'Reindex knowledge document',
    description:
      'Queue one document for indexing again (e.g. after an error, or after an embeddings key was added).',
    inputSchema: { id: documentId },
    annotations: OPEN_WORLD,
    run: async (client, { id }) =>
      jsonResult(await client.reindexKnowledgeDocument(id)),
  }),

  defineTool({
    name: 'update_agent_tools',
    toolset: 'agent',
    category: 'config',
    confirmation: 'confirm',
    title: 'Edit agent tools',
    description:
      'Turn agent tools on/off and set their allow-lists (ids from the catalog tools; empty list = nothing allowed). Only the tools and fields passed change. Tool keys: get_agent_tools. Turning ON a write tool needs confirm=true, and so does any change other than turning tools off while the agent is answering customers (auto-reply ON): without it nothing changes and a summary is returned — show it to the user, get approval, then call again with confirm=true.',
    inputSchema: {
      tools: z
        .record(z.string(), TOOL_SETTING)
        .describe(
          'Keyed by tool key: { enabled?, visible_fields?, pipeline_ids?, stage_ids?, tag_ids?, writable_fields? }.'
        ),
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: updateAgentTools,
  }),

  defineTool({
    name: 'create_agent_example',
    toolset: 'agent',
    category: 'config',
    title: 'Add agent example',
    description:
      'Add an example of how this business answers. It is saved as a CANDIDATE (personal data masked) and reaches no prompt until approved with update_agent_example status="approved".',
    inputSchema: {
      customer_message: z.string().min(1).max(1000),
      ideal_response: z.string().min(1).max(2000),
      tags: z.array(z.string()).max(10).optional(),
    },
    annotations: OPEN_WORLD,
    run: async (client, body) =>
      jsonResult(await client.createAgentExample(definedOnly(body))),
  }),

  defineTool({
    name: 'update_agent_example',
    toolset: 'agent',
    category: 'config',
    title: 'Edit or review agent example',
    description:
      'Approve (status="approved"), reject or reopen an example, and/or edit its texts and tags. Approved examples are used by the agent as style references.',
    inputSchema: {
      id: exampleId,
      status: z.enum(['candidate', 'approved', 'rejected']).optional(),
      customer_message: z.string().min(1).max(1000).optional(),
      ideal_response: z.string().min(1).max(2000).optional(),
      tags: z.array(z.string()).max(10).optional(),
    },
    annotations: OPEN_WORLD,
    run: async (client, { id, ...changes }) => {
      const body = definedOnly(changes);
      if (Object.keys(body).length === 0) {
        return errorResult('Nothing to update: pass at least one field.');
      }
      return jsonResult(await client.updateAgentExample(id, body));
    },
  }),

  // --- delete ------------------------------------------------------
  defineTool({
    name: 'delete_knowledge_document',
    toolset: 'agent',
    category: 'delete',
    title: 'Delete knowledge document',
    description:
      'Delete a knowledge document permanently. Requires confirm=true and expected_name equal to the document title (read it with get_knowledge_document). To only hide it from the agent, use update_knowledge_document is_enabled=false.',
    inputSchema: {
      id: documentId,
      expected_name: expectedNameField,
      confirm: confirmField,
    },
    annotations: OPEN_WORLD,
    run: deleteKnowledgeDocument,
  }),

  defineTool({
    name: 'delete_agent_example',
    toolset: 'agent',
    category: 'delete',
    unnamed: true,
    title: 'Delete agent example',
    description:
      'Delete an agent example permanently. Requires confirm=true (examples have no name). To only keep it out of prompts, set status="rejected" with update_agent_example.',
    inputSchema: { id: exampleId, confirm: confirmField },
    annotations: OPEN_WORLD,
    run: async (client, args) => {
      const gate = requireConfirm(args.confirm, {
        action: `Delete agent example ${args.id} permanently. This cannot be undone.`,
      });
      if (gate) return gate;
      return jsonResult(await client.deleteAgentExample(args.id));
    },
  }),
];
