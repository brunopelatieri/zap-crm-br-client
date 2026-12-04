// ============================================================
// Tool registration — decides which tools exist for this process.
//
// A tool is registered only when its toolset is selected
// (ZAPCRM_TOOLSETS, `core` always) AND its category is allowed by the
// opt-ins (ZAPCRM_ENABLE_*; `read` needs none). Anything else is never
// registered, so the model never sees it.
//
// How a phase (SPEC 090 F2–F7) adds tools:
//   1. Create tools/<resource>.ts exporting `<resource>Tools:
//      ToolDefinition[]`, each built with defineTool (define.ts) with its
//      toolset — or several, e.g. NON_CORE_TOOLSETS for the account:read
//      catalogues (P-17) — and its category. Tools that delete or go
//      live use confirmField/expectedNameField and requireConfirm /
//      requireDeleteConfirm (confirm.ts). Client calls go in client.ts.
//   2. Create tools/<resource>.test.ts next to it: the refusal without
//      confirm, the summary, and the request each tool sends.
//   3. Add ONE line to ALL_TOOLS below: `...<resource>Tools,`.
//   4. registration.test.ts expects exactly the tools it lists: add the
//      new names there (and to manifest.json `tools` only if they are in
//      core). Nothing else in this file changes.
// ============================================================

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { WacrmClient } from '../client.js';
import type { Config } from '../config.js';
import { anyToolsetSelected, categoryAllowed } from '../toolsets.js';
import type { ToolDefinition } from './define.js';
import { agentTools } from './agent.js';
import { automationsTools } from './automations.js';
import { broadcastTools } from './broadcast.js';
import { broadcastsTools } from './broadcasts.js';
import { catalogTools } from './catalogs.js';
import { contactsTools } from './contacts.js';
import { formsTools } from './forms.js';
import { flowsTools } from './flows.js';
import { readTools } from './read.js';
import { writeTools } from './write.js';

export const ALL_TOOLS: readonly ToolDefinition[] = [
  ...readTools,
  ...writeTools,
  ...broadcastTools,
  ...contactsTools,
  ...catalogTools,
  ...formsTools,
  ...flowsTools,
  ...automationsTools,
  ...agentTools,
  ...broadcastsTools,
];

/** The tools this configuration exposes, in registration order. */
export function selectTools(
  config: Pick<Config, 'toolsets' | 'optIns'>,
  tools: readonly ToolDefinition[] = ALL_TOOLS
): ToolDefinition[] {
  return tools.filter(
    (tool) =>
      anyToolsetSelected(tool.toolsets, config.toolsets) &&
      categoryAllowed(tool.category, config.optIns)
  );
}

/** Registers the selected tools and returns their names. */
export function registerTools(
  server: McpServer,
  client: WacrmClient,
  config: Pick<Config, 'toolsets' | 'optIns'>
): string[] {
  const selected = selectTools(config);
  for (const tool of selected) tool.register(server, client);
  return selected.map((tool) => tool.name);
}
