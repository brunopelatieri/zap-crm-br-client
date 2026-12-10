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
// Platform toolset (SPEC 091 F4a): ZAPCRM_PLATFORM_KEY, a key created
// by the platform owner in /admin/settings, turns on the separate
// `platform` toolset (/api/platform/v1). It is never selected by
// ZAPCRM_TOOLSETS nor by `all`, and its writes need their own opt-in,
// ZAPCRM_PLATFORM_ENABLE_WRITES. With a platform key, ZAPCRM_API_KEY
// becomes optional: one process can serve only the platform.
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

/** The owner's platform toolset (SPEC 091 F4a). */
export interface PlatformConfig {
  /** A `zapcrm_platform_` key (ZAPCRM_PLATFORM_KEY). */
  key: string;
  /** ZAPCRM_PLATFORM_ENABLE_WRITES: account writes; off by default. */
  enableWrites: boolean;
}

export interface Config {
  baseUrl: string;
  /** Absent only when a platform key is set (platform-only process). */
  apiKey?: string;
  /** Present only when ZAPCRM_PLATFORM_KEY is set. */
  platform?: PlatformConfig;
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

/** Like readVar, without the WACRM_* fallback. */
function readZapcrmOnly(env: Env, suffix: string): string | undefined {
  const value = env[`ZAPCRM_${suffix}`]?.trim();
  if (!value || /^\$\{[^}]*\}$/.test(value)) return undefined;
  return value;
}

function truthy(value: string | undefined): boolean {
  if (!value) return false;
  const v = value.toLowerCase();
  return v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True when the URL points at this machine (the only place plain http is safe). */
export function isLoopbackUrl(url: string): boolean {
  try {
    return LOOPBACK_HOSTS.has(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function loadConfig(env: Env = process.env): Config {
  const baseUrlRaw = readVar(env, 'BASE_URL');
  const apiKey = readVar(env, 'API_KEY');
  // Only the ZAPCRM_ name: the platform toolset has no upstream WACRM_*.
  const platformKey = readZapcrmOnly(env, 'PLATFORM_KEY');

  const missing: string[] = [];
  if (!baseUrlRaw) missing.push('ZAPCRM_BASE_URL');
  if (!apiKey && !platformKey) missing.push('ZAPCRM_API_KEY');
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')} ` +
        `(the WACRM_* names are accepted too). ` +
        `Set ZAPCRM_BASE_URL to your instance URL (e.g. https://crm.example.com) ` +
        `and ZAPCRM_API_KEY to a key from Settings → API keys.`
    );
  }

  // The platform API answers a uniform 404 to any bad key, so a key of
  // the wrong kind would only surface as "Not found" on every tool.
  // The secret itself is never echoed.
  if (platformKey && !platformKey.startsWith('zapcrm_platform_')) {
    throw new Error(
      'ZAPCRM_PLATFORM_KEY must be a platform key (it starts with ' +
        '"zapcrm_platform_"), created in /admin/settings → Platform API keys. ' +
        'An account key (wacrm_live_…) goes in ZAPCRM_API_KEY.'
    );
  }

  // Normalise: strip a trailing slash so path joins are predictable.
  const baseUrl = baseUrlRaw!.replace(/\/+$/, '');
  if (!/^https?:\/\//.test(baseUrl)) {
    throw new Error(
      `ZAPCRM_BASE_URL must start with http:// or https:// (got "${baseUrl}").`
    );
  }

  // SPEC 091 S-6: the platform key is the most privileged credential of the
  // instance. Over plain http it would travel in clear text, so it is only
  // accepted with https, or with http to this machine (local development).
  if (platformKey && /^http:\/\//i.test(baseUrl) && !isLoopbackUrl(baseUrl)) {
    throw new Error(
      'ZAPCRM_PLATFORM_KEY requires an https:// ZAPCRM_BASE_URL ' +
        '(plain http is accepted only for localhost, 127.0.0.1 and [::1]).'
    );
  }

  return {
    baseUrl,
    ...(apiKey ? { apiKey } : {}),
    ...(platformKey
      ? {
          platform: {
            key: platformKey,
            enableWrites: truthy(readZapcrmOnly(env, 'PLATFORM_ENABLE_WRITES')),
          },
        }
      : {}),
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
