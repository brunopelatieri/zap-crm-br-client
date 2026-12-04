// ============================================================
// Configuration — read once at startup from the environment.
//
// The server needs the URL of a ZAP CRM BR instance and an API key.
// ZAPCRM_TOOLSETS picks which groups of tools exist (SPEC 090 M-13),
// and four opt-ins decide whether tools that change anything are
// registered at all. By default the server is READ-ONLY: an MCP client
// never sees a tool that mutates data, configuration or sends a
// message unless the operator turns it on deliberately. The API key's
// own scopes are still enforced server-side on top of this — this is
// a second, client-side guard, not a replacement.
//
// Every ZAPCRM_* variable also accepts the upstream WACRM_* name as a
// synonym, so an installation configured for wacrm-mcp keeps working.
// When both are set, ZAPCRM_* wins.
// ============================================================

import {
  parseToolsets,
  type OptIns,
  type ResourceToolset,
} from './toolsets.js';

export interface Config {
  baseUrl: string;
  apiKey: string;
  toolsets: Set<ResourceToolset>;
  optIns: OptIns;
  /** Per-attempt timeout of an API call, in ms (ZAPCRM_TIMEOUT_MS). */
  timeoutMs: number;
}

/** ZAPCRM_TIMEOUT_MS bounds: 1 s to 10 min. */
export const TIMEOUT_MS = { default: 30_000, min: 1_000, max: 600_000 };

function parseTimeout(value: string | undefined): number {
  if (value === undefined) return TIMEOUT_MS.default;
  // A decimal is accepted (a host may render the .mcpb number field as
  // "30000.0") and rounded.
  const n = Math.round(Number(value));
  if (
    !/^\d+(\.\d+)?$/.test(value) ||
    n < TIMEOUT_MS.min ||
    n > TIMEOUT_MS.max
  ) {
    throw new Error(
      `ZAPCRM_TIMEOUT_MS must be a number of milliseconds between ` +
        `${TIMEOUT_MS.min} and ${TIMEOUT_MS.max} (got "${value}").`
    );
  }
  return n;
}

export type Env = Record<string, string | undefined>;

/**
 * Read `ZAPCRM_<suffix>`, falling back to `WACRM_<suffix>` only when the
 * ZAPCRM_ variable is absent: if it is present at all, it decides, even
 * blank (so a switch turned off in the .mcpb never lets an old WACRM_*
 * value from the environment back in). Blank values count as unset,
 * and so does an unresolved `${...}` template (a host that leaves an
 * optional field of the .mcpb manifest unsubstituted must not turn
 * into a garbage value).
 */
export function readVar(env: Env, suffix: string): string | undefined {
  const primary = env[`ZAPCRM_${suffix}`];
  const value = (primary ?? env[`WACRM_${suffix}`])?.trim();
  if (!value || /^\$\{[^}]*\}$/.test(value)) return undefined;
  return value;
}

function truthy(value: string | undefined): boolean {
  if (!value) return false;
  const v = value.toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

export function loadConfig(env: Env = process.env): Config {
  const baseUrlRaw = readVar(env, 'BASE_URL');
  const apiKey = readVar(env, 'API_KEY');

  const missing: string[] = [];
  if (!baseUrlRaw) missing.push('ZAPCRM_BASE_URL');
  if (!apiKey) missing.push('ZAPCRM_API_KEY');
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')} ` +
        `(the WACRM_* names are accepted too). ` +
        `Set ZAPCRM_BASE_URL to your instance URL (e.g. https://crm.example.com) ` +
        `and ZAPCRM_API_KEY to a key from Settings → API keys.`
    );
  }

  // Normalise: strip a trailing slash so path joins are predictable.
  const baseUrl = baseUrlRaw!.replace(/\/+$/, '');
  if (!/^https?:\/\//.test(baseUrl)) {
    throw new Error(
      `ZAPCRM_BASE_URL must start with http:// or https:// (got "${baseUrl}").`
    );
  }

  return {
    baseUrl,
    apiKey: apiKey!,
    toolsets: parseToolsets(readVar(env, 'TOOLSETS')),
    timeoutMs: parseTimeout(readVar(env, 'TIMEOUT_MS')),
    optIns: {
      writes: truthy(readVar(env, 'ENABLE_WRITES')),
      config: truthy(readVar(env, 'ENABLE_CONFIG')),
      deletes: truthy(readVar(env, 'ENABLE_DELETES')),
      broadcasts: truthy(readVar(env, 'ENABLE_BROADCASTS')),
    },
  };
}
