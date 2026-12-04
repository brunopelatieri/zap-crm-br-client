// ============================================================
// API key scopes — pure, unit-testable, no I/O.
//
// Authorization for the public API is *scopes-only*: a key's
// capabilities are defined entirely by the scopes granted to it at
// creation, independent of the role of the user who minted it. (We
// still gate *key creation* at admin+, so only trusted members can
// hand out capabilities — see the management routes.)
//
// A scope is `<resource>:<action>`. Endpoints declare the single
// scope they require; `requireApiKey(request, scope)` enforces it.
// Adding a capability = one entry here + the endpoint that checks
// it. No migration needed (the DB stores scopes as a free `text[]`).
// ============================================================

export const API_SCOPES = [
  'messages:send',
  'messages:read',
  'contacts:read',
  'contacts:write',
  'conversations:read',
  'broadcasts:send',
  'webhooks:manage',
  'ingest:write',
  // SPEC 090 §4.1 (M-3): management scopes. Granting one is harmless
  // before its endpoints ship (F2–F7) — nothing checks it yet. An
  // existing key never gains a new scope on its own.
  'account:read',
  'contacts:delete',
  'broadcasts:read',
  'broadcasts:write',
  'forms:read',
  'forms:write',
  'forms:delete',
  'automations:read',
  'automations:write',
  'flows:read',
  'flows:write',
  'agent:read',
  'agent:write',
] as const;

export type ApiScope = (typeof API_SCOPES)[number];

/**
 * English descriptions — the vocabulary of `docs/public-api.md`
 * § Scopes. The key-creation UI shows the translated copy from
 * `Settings.apiKeys.scopeDescriptions.<resource>.<action>` instead.
 */
export const SCOPE_DESCRIPTIONS: Record<ApiScope, string> = {
  'messages:send': 'Send WhatsApp messages',
  'messages:read': 'Read messages and their delivery status',
  'contacts:read': 'List and read contacts',
  'contacts:write': 'Create and update contacts',
  'conversations:read': 'List and read conversations',
  'broadcasts:send': 'Launch and schedule broadcast campaigns',
  'webhooks:manage': 'Register and manage outbound event webhooks',
  'ingest:write':
    'Create contacts from an inbound webhook (POST /api/v1/ingest/contact)',
  'account:read':
    'Read account catalogs: templates, tags, custom fields, pipelines and assignable members',
  'contacts:delete':
    'Delete contacts (irreversible, so separate from contacts:write)',
  'broadcasts:read': 'List and read broadcasts',
  'broadcasts:write':
    'Create and edit draft broadcasts, unschedule and delete them (scheduling and launching require broadcasts:send)',
  'forms:read': 'Read forms and their responses',
  'forms:write': 'Create, edit, publish and archive forms, and generate links',
  'forms:delete': 'Delete forms and erase their responses',
  'automations:read': 'Read automations and the trigger and step schema',
  'automations:write':
    'Create, edit, duplicate, activate, deactivate and delete automations',
  'flows:read': 'Read flows, their runs and the node schema',
  'flows:write': 'Create, edit, activate, deactivate and delete flows',
  'agent:read':
    'Read the AI agent configuration (never its keys), prompt versions, knowledge base, tools and examples',
  'agent:write':
    'Edit the agent prompt and parameters, manage knowledge documents, toggle tools and test the agent',
};

// Generic on purpose: a conditional type distributes over a union only
// when it checks a naked type parameter. Written inline on `ApiScope`,
// it collapses to `string` and stops catching typos in SCOPE_GROUPS.
type ResourceOf<S> = S extends `${infer R}:${string}` ? R : never;

/** The resource half of a scope (`contacts` in `contacts:write`). */
export type ScopeResource = ResourceOf<ApiScope>;

/**
 * Scopes grouped by resource, in the order the key-creation UI shows
 * them (read → write → delete/send inside each group). Every scope of
 * `API_SCOPES` appears exactly once — enforced by `scopes.test.ts`.
 */
export const SCOPE_GROUPS: readonly {
  resource: ScopeResource;
  scopes: readonly ApiScope[];
}[] = [
  { resource: 'account', scopes: ['account:read'] },
  { resource: 'messages', scopes: ['messages:read', 'messages:send'] },
  { resource: 'conversations', scopes: ['conversations:read'] },
  {
    resource: 'contacts',
    scopes: ['contacts:read', 'contacts:write', 'contacts:delete'],
  },
  {
    resource: 'broadcasts',
    scopes: ['broadcasts:read', 'broadcasts:write', 'broadcasts:send'],
  },
  { resource: 'forms', scopes: ['forms:read', 'forms:write', 'forms:delete'] },
  {
    resource: 'automations',
    scopes: ['automations:read', 'automations:write'],
  },
  { resource: 'flows', scopes: ['flows:read', 'flows:write'] },
  { resource: 'agent', scopes: ['agent:read', 'agent:write'] },
  { resource: 'webhooks', scopes: ['webhooks:manage'] },
  { resource: 'ingest', scopes: ['ingest:write'] },
];

/** Split a scope into its resource and action halves. */
export function splitScope(scope: ApiScope): {
  resource: ScopeResource;
  action: string;
} {
  const i = scope.indexOf(':');
  return {
    resource: scope.slice(0, i) as ScopeResource,
    action: scope.slice(i + 1),
  };
}

/** Type-narrow an unknown value into a valid `ApiScope`. */
export function isApiScope(value: unknown): value is ApiScope {
  return (
    typeof value === 'string' &&
    (API_SCOPES as readonly string[]).includes(value)
  );
}

/**
 * Validate and de-duplicate a caller-supplied scope list. Returns
 * the cleaned list, or `null` if any entry is not a known scope
 * (callers turn that into a 400). An empty input is valid — it
 * yields a key that authenticates but can't do anything beyond the
 * scope-free endpoints (e.g. `GET /api/v1/me`).
 */
export function normalizeScopes(input: unknown): ApiScope[] | null {
  if (!Array.isArray(input)) return null;
  const out: ApiScope[] = [];
  for (const entry of input) {
    if (!isApiScope(entry)) return null;
    if (!out.includes(entry)) out.push(entry);
  }
  return out;
}

/**
 * True iff `granted` contains `required`. The single source of
 * truth for "is this key allowed to do X?" — both `requireApiKey`
 * and any future inline check should call this rather than poking
 * at the array directly.
 */
export function hasScope(
  granted: readonly string[],
  required: ApiScope
): boolean {
  return granted.includes(required);
}
