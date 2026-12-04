// ============================================================
// Tool definitions — declarative, so registration can be filtered.
//
// Each tool declares one or more toolsets (ZAPCRM_TOOLSETS) and its
// category (which ZAPCRM_ENABLE_* opt-in it needs). tools/index.ts
// registers only the definitions with at least one selected toolset
// and an allowed category: a tool outside them is never registered,
// so the model never sees it. A tool shared by several resources
// (e.g. the account:read catalogues, SPEC 090 P-17) lists them all
// and appears as soon as any of them is on.
//
// defineTool also enforces the M-4 invariants when the module loads,
// so a future tool cannot forget them:
// - `delete` tools need confirm + expected_name;
// - `broadcast` tools need at least confirm;
// - any tool with confirmation is marked destructiveHint;
// - `read` tools are marked readOnlyHint, all others are not.
// ============================================================

import type {
  McpServer,
  ToolCallback,
} from '@modelcontextprotocol/sdk/server/mcp.js';
import type {
  ShapeOutput,
  ZodRawShapeCompat,
} from '@modelcontextprotocol/sdk/server/zod-compat.js';
import type {
  CallToolResult,
  ToolAnnotations,
} from '@modelcontextprotocol/sdk/types.js';
import type { WacrmClient } from '../client.js';
import type { ResourceToolset, ToolCategory } from '../toolsets.js';
import { handle } from './shared.js';

/**
 * - `none`: runs on call.
 * - `confirm`: needs `confirm: true` (goes into production).
 * - `confirm_name`: needs `confirm: true` and `expected_name` (deletes).
 */
export type Confirmation = 'none' | 'confirm' | 'confirm_name';

export interface ToolSpec<S extends ZodRawShapeCompat> {
  name: string;
  /** One toolset, or several: registered if ANY of them is selected. */
  toolset: ResourceToolset | readonly ResourceToolset[];
  category: ToolCategory;
  confirmation?: Confirmation;
  /**
   * Delete tools only: the resource has no name to compare (an agent
   * example, SPEC 090 §5.3), so the delete needs `confirm` and no
   * `expected_name`. Must be declared; never inferred.
   */
  unnamed?: true;
  title: string;
  description: string;
  inputSchema: S;
  /** Extra hints; readOnlyHint and title are derived, not set here. */
  annotations?: Omit<ToolAnnotations, 'title' | 'readOnlyHint'>;
  run: (client: WacrmClient, args: ShapeOutput<S>) => Promise<CallToolResult>;
}

export interface ToolDefinition {
  readonly name: string;
  /** Never empty, no duplicates. */
  readonly toolsets: readonly ResourceToolset[];
  readonly category: ToolCategory;
  readonly confirmation: Confirmation;
  readonly annotations: ToolAnnotations;
  register(server: McpServer, client: WacrmClient): void;
}

export function defineTool<S extends ZodRawShapeCompat>(
  spec: ToolSpec<S>
): ToolDefinition {
  const confirmation: Confirmation =
    spec.confirmation ??
    (spec.category === 'delete'
      ? spec.unnamed
        ? 'confirm'
        : 'confirm_name'
      : spec.category === 'broadcast'
        ? 'confirm'
        : 'none');

  const fail = (why: string): never => {
    throw new Error(`Tool ${spec.name}: ${why}`);
  };
  const toolsets: readonly ResourceToolset[] = [
    ...new Set(
      typeof spec.toolset === 'string' ? [spec.toolset] : spec.toolset
    ),
  ];
  if (toolsets.length === 0) fail('declare at least one toolset.');
  if (spec.unnamed && spec.category !== 'delete') {
    fail('`unnamed` only applies to delete tools.');
  }
  const deleteConfirmation = spec.unnamed ? 'confirm' : 'confirm_name';
  if (spec.category === 'delete' && confirmation !== deleteConfirmation) {
    fail(
      spec.unnamed
        ? 'unnamed delete tools require confirmation "confirm".'
        : 'delete tools require confirmation "confirm_name".'
    );
  }
  if (spec.category === 'broadcast' && confirmation === 'none') {
    fail('broadcast tools require confirmation.');
  }
  if (spec.category === 'read' && confirmation !== 'none') {
    fail('read tools cannot require confirmation.');
  }
  // Both fields must be optional: a call without them has to reach the
  // gate and get the summary, not fail schema validation.
  const isOptionalField = (key: string): boolean => {
    const field = (spec.inputSchema as Record<string, unknown>)[key] as
      { isOptional?: () => boolean } | undefined;
    return typeof field?.isOptional === 'function' && field.isOptional();
  };
  if (confirmation !== 'none' && !isOptionalField('confirm')) {
    fail('inputSchema must include an optional `confirm` (use confirmField).');
  }
  if (confirmation === 'confirm_name' && !isOptionalField('expected_name')) {
    fail(
      'inputSchema must include an optional `expected_name` (use expectedNameField).'
    );
  }

  const annotations: ToolAnnotations = {
    ...spec.annotations,
    title: spec.title,
    readOnlyHint: spec.category === 'read',
    ...(confirmation !== 'none' ? { destructiveHint: true } : {}),
  };

  return {
    name: spec.name,
    toolsets,
    category: spec.category,
    confirmation,
    annotations,
    register(server, client) {
      const callback = handle((args: ShapeOutput<S>) => spec.run(client, args));
      server.registerTool(
        spec.name,
        {
          title: spec.title,
          description: spec.description,
          inputSchema: spec.inputSchema,
          annotations,
        },
        // ToolCallback<S> is a conditional type TS cannot resolve while S
        // is generic; at runtime the SDK passes the parsed args first.
        callback as unknown as ToolCallback<S>
      );
    },
  };
}
