// ============================================================
// Toolsets and tool categories (SPEC 090 §5.3, M-13).
//
// Sixty tools loaded at once make the model choose worse and waste
// context, so tools are grouped into toolsets the operator turns on
// with ZAPCRM_TOOLSETS. `core` is always on and holds exactly the
// tools that existed before SPEC 090; the resource toolsets start
// empty and receive their tools in F2–F7.
//
// Orthogonally, every tool has a category. The category decides which
// opt-in (ZAPCRM_ENABLE_*) must be on for the tool to be registered at
// all: `read` needs none.
// ============================================================

/** Toolsets that hold tools. `all` is only a selector, never a home. */
export const RESOURCE_TOOLSETS = [
  'core',
  'contacts',
  'broadcasts',
  'forms',
  'automations',
  'flows',
  'agent',
] as const;

export type ResourceToolset = (typeof RESOURCE_TOOLSETS)[number];

/**
 * Every toolset except `core`. A tool that serves all resources
 * without belonging to `core` — the account:read catalogues (templates,
 * tags, custom fields, pipelines, members; SPEC 090 P-17) — declares
 * these, so it shows up as soon as any resource toolset is on while
 * `core` keeps exactly its 11 tools.
 */
export const NON_CORE_TOOLSETS = RESOURCE_TOOLSETS.filter(
  (t): t is Exclude<ResourceToolset, 'core'> => t !== 'core'
);

/** Whether a tool declaring `toolsets` is selected: any one is enough. */
export function anyToolsetSelected(
  toolsets: readonly ResourceToolset[],
  selected: ReadonlySet<ResourceToolset>
): boolean {
  return toolsets.some((t) => selected.has(t));
}

/** Values accepted by ZAPCRM_TOOLSETS. */
export const TOOLSET_VALUES = [...RESOURCE_TOOLSETS, 'all'] as const;

export type ToolsetValue = (typeof TOOLSET_VALUES)[number];

/**
 * - `read`: never changes anything.
 * - `write`: creates or edits data (contact, message, broadcast draft).
 * - `config`: creates or edits configuration (agent prompt, knowledge
 *   base, form, automation, flow).
 * - `delete`: removes something.
 * - `broadcast`: launches or schedules a mass send.
 */
export const TOOL_CATEGORIES = [
  'read',
  'write',
  'config',
  'delete',
  'broadcast',
] as const;

export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

/** Opt-in flags, one per non-read category. */
export interface OptIns {
  writes: boolean;
  config: boolean;
  deletes: boolean;
  broadcasts: boolean;
}

/** Whether a tool of this category may be registered under these opt-ins. */
export function categoryAllowed(
  category: ToolCategory,
  optIns: OptIns
): boolean {
  switch (category) {
    case 'read':
      return true;
    case 'write':
      return optIns.writes;
    case 'config':
      return optIns.config;
    case 'delete':
      return optIns.deletes;
    case 'broadcast':
      return optIns.broadcasts;
  }
}

/**
 * Parse a ZAPCRM_TOOLSETS value: comma-separated, case-insensitive,
 * blanks ignored. `core` is always included; `all` expands to every
 * toolset. An unknown name is an error, so a typo never silently
 * hides the tools the operator asked for.
 */
export function parseToolsets(raw: string | undefined): Set<ResourceToolset> {
  const selected = new Set<ResourceToolset>(['core']);
  if (!raw) return selected;

  const unknown: string[] = [];
  for (const part of raw.split(',')) {
    const name = part.trim().toLowerCase();
    if (!name) continue;
    if (name === 'all') {
      for (const t of RESOURCE_TOOLSETS) selected.add(t);
    } else if ((RESOURCE_TOOLSETS as readonly string[]).includes(name)) {
      selected.add(name as ResourceToolset);
    } else {
      unknown.push(part.trim());
    }
  }

  if (unknown.length > 0) {
    throw new Error(
      `Unknown toolset(s) in ZAPCRM_TOOLSETS: ${unknown.join(', ')}. ` +
        `Valid values: ${TOOLSET_VALUES.join(', ')}.`
    );
  }
  return selected;
}
