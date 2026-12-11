// ============================================================
// ZAP CRM BR public API client.
//
// A thin wrapper over the `/api/v1` REST surface. It attaches the
// bearer key, unwraps the `{ data }` / `{ error }` envelope, and
// turns API failures into a typed WacrmApiError the tools can render
// cleanly. Nothing here knows about MCP — it's just the CRM API.
//
// Idempotency (SPEC 090 §4.8, M-11): every write (POST/PUT/PATCH/
// DELETE) carries an `Idempotency-Key` generated once per call and
// reused on every retry of that same call. Routes that create
// something (POST /contacts, /broadcasts, /forms, /flows,
// /automations, the duplicates, the broadcast launch and schedule…)
// honour it once migration 109 is applied: a repeat with the same key
// replays the stored answer instead of running again.
//
// Timeout: every attempt is cut after `timeoutMs` (ZAPCRM_TIMEOUT_MS,
// 30 s by default) with AbortSignal.timeout. Routes the server lets
// run longer (a broadcast launch, knowledge indexing, an agent test)
// get at least their own server limit plus a margin.
//
// Retries (at most `maxRetries` after the first attempt, backoff
// capped): only a read (GET), or a write that carries the key and
// that is safe to repeat — because the server dedupes it by key, or
// because doing it twice leaves the same state (PUT/PATCH to fixed
// values, activate, add tags, DELETE). A write that does neither is
// marked `retry: false` (creating a form
// link, restoring a prompt version, testing the agent, deleting ALL
// responses of a form) and is repeated only when the request provably
// never left this machine (connection refused, DNS failure).
// Repeated: a timeout, a network failure, 502/503/504, 429 and
// `409 idempotency_key_in_progress` (both honouring Retry-After).
// Never repeated: any other 4xx, and 500 — a 500 may have written.
//
// Requires an instance with SPEC 090 F1 and migration 109: an older one
// ignores the key, and a repeated launch could run twice.
// ============================================================

import { randomUUID } from 'node:crypto';
import { TIMEOUT_MS, type Config } from './config.js';

/** A structured error from the API envelope (`{ error: { code, message } }`). */
export class WacrmApiError extends Error {
  readonly status: number;
  readonly code: string;
  /**
   * The envelope's `error.details` (validation issues, the ids of an
   * invalid_reference, a quota's used/limit, a send window's
   * suggested_at…): what the model needs to fix the call.
   */
  readonly details?: unknown;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = 'WacrmApiError';
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export interface Paginated<T> {
  data: T[];
  next_cursor: string | null;
}

/** fetch's `redirect` option (no DOM lib in this package). */
export type RedirectMode = 'follow' | 'error' | 'manual';

export interface ClientOptions {
  /** Injected in tests; defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Retries after the first attempt, for retryable failures only. */
  maxRetries?: number;
  /** Base delay between retries, doubled on each retry (capped). */
  retryDelayMs?: number;
  /** Key generator, injected in tests; defaults to a random UUID. */
  newIdempotencyKey?: () => string;
  /** Waits between retries; injected in tests. */
  sleep?: (ms: number) => Promise<void>;
  /**
   * Path prefix of the API, `/api/v1` by default. The platform client
   * (platform-client.ts, SPEC 091 F4a) passes `/api/platform/v1`.
   */
  apiPrefix?: string;
  /**
   * What fetch does with a 3xx; the platform client passes `error`
   * (SPEC 091 F4B-11): its API never redirects, and following one would
   * resend the key on the same origin and a write's body on a 307/308.
   */
  redirect?: RedirectMode;
}

/** Per-attempt timeout when the config gives none. */
export const DEFAULT_TIMEOUT_MS = TIMEOUT_MS.default;
/** Longest wait between two attempts computed by the backoff. */
const MAX_BACKOFF_MS = 5_000;
/**
 * Longest Retry-After this client sleeps through. A longer one (a rate
 * limit with a minute to go) is surfaced to the model instead of
 * blocking the tool call.
 */
const MAX_RETRY_AFTER_MS = 10_000;
/** Margin over a route's own server time limit. */
const SLOW_ROUTE_MARGIN_MS = 10_000;

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/**
 * Network error codes raised before the request left this machine: safe
 * to repeat for any call, even one marked `retry: false`.
 */
const NOT_SENT_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);
const RETRY_STATUSES = new Set([429, 502, 503, 504]);

export interface RequestOptions {
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  /**
   * false for a write the server does not dedupe by Idempotency-Key and
   * that is not idempotent by nature: it is never repeated.
   */
  retry?: boolean;
  /** The route's own server time limit (`maxDuration`), in seconds. */
  serverLimitS?: number;
}

type Attempt =
  | { kind: 'response'; status: number; headers: Headers; text: string }
  | { kind: 'error'; err: unknown };

function neverSent(err: unknown): boolean {
  const cause = (err as { cause?: { code?: unknown } } | undefined)?.cause;
  return typeof cause?.code === 'string' && NOT_SENT_CODES.has(cause.code);
}

function isTimeout(err: unknown): boolean {
  const name = (err as { name?: unknown } | undefined)?.name;
  return name === 'TimeoutError' || name === 'AbortError';
}

/** Retry-After in ms: delta-seconds or an HTTP date; null when absent. */
export function parseRetryAfter(
  value: string | null,
  now: number = Date.now()
): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
}

function errorCodeOf(text: string): string | undefined {
  try {
    const code = (JSON.parse(text) as { error?: { code?: unknown } })?.error
      ?.code;
    return typeof code === 'string' ? code : undefined;
  } catch {
    return undefined;
  }
}

/**
 * One URL path segment. encodeURIComponent leaves `.` alone, and the URL
 * parser collapses a `.` or `..` segment (also `%2e`), so
 * `/contacts/c1/tags/..` would become `/contacts/c1/` and a DELETE meant
 * for a tag would hit the contact. Such a segment is refused.
 */
export function pathSegment(value: string): string {
  if (/^(\.|%2e){1,2}$/i.test(value)) {
    throw new WacrmApiError(
      0,
      'bad_request',
      `"${value}" cannot be used in a URL path; pass the resource id instead.`
    );
  }
  return encodeURIComponent(value);
}

/** fetch's rejection for a 3xx under `redirect: 'error'` (undici: "unexpected redirect"). */
function isRefusedRedirect(err: unknown): boolean {
  const cause = (err as { cause?: { message?: unknown } } | null)?.cause;
  return typeof cause?.message === 'string' && /redirect/i.test(cause.message);
}

/** `?dry_run=true` only when asked; otherwise no query at all. */
function dryRunQuery(dryRun: boolean | undefined) {
  return dryRun ? { dry_run: 'true' } : undefined;
}

export class WacrmClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly newIdempotencyKey: () => string;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly apiPrefix: string;
  private readonly redirect: RedirectMode | undefined;

  constructor(
    config: Pick<Config, 'baseUrl'> & { apiKey: string } & Partial<
        Pick<Config, 'timeoutMs'>
      >,
    options: ClientOptions = {}
  ) {
    this.baseUrl = config.baseUrl;
    this.apiKey = config.apiKey;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 300;
    this.newIdempotencyKey = options.newIdempotencyKey ?? randomUUID;
    this.sleep =
      options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.apiPrefix = options.apiPrefix ?? '/api/v1';
    this.redirect = options.redirect;
  }

  /** One attempt: the response with its body read, or what was thrown. */
  private async attempt(
    url: URL,
    init: RequestInit,
    timeoutMs: number
  ): Promise<Attempt> {
    try {
      const res = await this.fetchImpl(url, {
        ...init,
        ...(this.redirect ? { redirect: this.redirect } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
      // The body is read under the same signal: a stalled body counts
      // as a timeout of this attempt.
      const text = await res.text();
      return {
        kind: 'response',
        status: res.status,
        headers: res.headers,
        text,
      };
    } catch (err) {
      return { kind: 'error', err };
    }
  }

  /**
   * How long to wait before repeating this attempt, or null when it
   * must not be repeated (success, a validation error, a 500, a wait
   * longer than MAX_RETRY_AFTER_MS).
   */
  private retryDelay(result: Attempt, attempt: number): number | null {
    const backoff = Math.min(this.retryDelayMs * 2 ** attempt, MAX_BACKOFF_MS);
    if (result.kind === 'error') return backoff;
    // A recorded answer replayed by the server (a kept 502, say) is final:
    // asking again only replays it once more.
    if (result.headers.get('Idempotent-Replayed') === 'true') return null;
    const inProgress =
      result.status === 409 &&
      errorCodeOf(result.text) === 'idempotency_key_in_progress';
    if (!RETRY_STATUSES.has(result.status) && !inProgress) return null;
    const retryAfter = parseRetryAfter(result.headers.get('Retry-After'));
    if (retryAfter === null) return backoff;
    return retryAfter > MAX_RETRY_AFTER_MS ? null : retryAfter;
  }

  protected async request<T>(
    method: string,
    path: string,
    options: RequestOptions = {}
  ): Promise<{ data: T; meta?: { next_cursor: string | null } }> {
    const url = new URL(`${this.baseUrl}${this.apiPrefix}${path}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined && value !== null && value !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: 'application/json',
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    // One key per call, generated before the first attempt so every
    // retry below sends the same one.
    const isWrite = WRITE_METHODS.has(method);
    const idempotencyKey = isWrite ? this.newIdempotencyKey() : undefined;
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const body =
      options.body !== undefined ? JSON.stringify(options.body) : undefined;

    // A read, or a write that carries its key and is safe to repeat.
    const canRetry =
      method === 'GET' || (Boolean(idempotencyKey) && options.retry !== false);
    const timeoutMs = Math.max(
      this.timeoutMs,
      options.serverLimitS
        ? options.serverLimitS * 1000 + SLOW_ROUTE_MARGIN_MS
        : 0
    );

    let result: Attempt;
    let attempt = 0;
    for (; ; attempt++) {
      result = await this.attempt(url, { method, headers, body }, timeoutMs);
      // F4B-11: a refused 3xx is final, not a network failure to repeat.
      if (
        result.kind === 'error' &&
        this.redirect === 'error' &&
        isRefusedRedirect(result.err)
      ) {
        throw new WacrmApiError(
          0,
          'redirect_refused',
          `ZAP CRM BR at ${this.baseUrl} answered with a redirect, which this client never follows. ` +
            'Set ZAPCRM_BASE_URL to the final https address of the instance.'
        );
      }
      // A call that may not be repeated still is when the request
      // provably never left this machine.
      const mayRetry =
        canRetry || (result.kind === 'error' && neverSent(result.err));
      const delay =
        mayRetry && attempt < this.maxRetries
          ? this.retryDelay(result, attempt)
          : null;
      if (delay === null) break;
      await this.sleep(delay);
    }

    // After a repeated write, the final answer may be about a state an
    // earlier attempt already changed (a DELETE that landed, then 404).
    const retriedNote =
      isWrite && attempt > 0
        ? ` (after ${attempt + 1} attempts; an earlier attempt may already have taken effect — read the resource before calling again)`
        : '';

    if (result.kind === 'error') {
      const err = result.err;
      if (isTimeout(err)) {
        throw new WacrmApiError(
          0,
          'timeout',
          `ZAP CRM BR at ${this.baseUrl} did not answer within ${Math.round(timeoutMs / 1000)}s` +
            (isWrite
              ? attempt > 0
                ? retriedNote
                : '; the write may still have taken effect — read the resource before calling again'
              : attempt > 0
                ? ` (after ${attempt + 1} attempts)`
                : '')
        );
      }
      const cause = (err as { cause?: { message?: string } }).cause;
      throw new WacrmApiError(
        0,
        'network_error',
        `Could not reach ZAP CRM BR at ${this.baseUrl}: ${(err as Error).message}` +
          (cause?.message ? ` (${cause.message})` : '') +
          (isWrite && attempt > 0
            ? retriedNote
            : isWrite && !neverSent(err)
              ? '; the write may still have taken effect — read the resource before calling again'
              : attempt > 0
                ? ` (after ${attempt + 1} attempts)`
                : '')
      );
    }

    const { status, text } = result;
    const okStatus = status >= 200 && status < 300;
    let payload: unknown = undefined;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        // Non-JSON body (e.g. an upstream proxy error page).
        if (!okStatus) {
          throw new WacrmApiError(
            status,
            'internal',
            text.slice(0, 500) + retriedNote
          );
        }
      }
    }

    if (!okStatus) {
      const envelope = payload as
        | { error?: { code?: string; message?: string; details?: unknown } }
        | undefined;
      const code = envelope?.error?.code ?? 'internal';
      let message =
        envelope?.error?.message ?? `Request failed with status ${status}`;
      // 429 and 409 in-progress carry a Retry-After we surface to the model.
      const retryAfterMs = parseRetryAfter(result.headers.get('Retry-After'));
      if (
        retryAfterMs !== null &&
        (status === 429 || status === 409 || status === 503)
      ) {
        message += ` (retry after ${Math.ceil(retryAfterMs / 1000)}s)`;
      }
      throw new WacrmApiError(
        status,
        code,
        message + retriedNote,
        envelope?.error?.details
      );
    }

    const envelope = payload as {
      data: T;
      meta?: { next_cursor: string | null };
    };
    return { data: envelope.data, meta: envelope.meta };
  }

  private async list<T>(
    path: string,
    query: Record<string, string | number | undefined>
  ): Promise<Paginated<T>> {
    const res = await this.request<T[]>('GET', path, { query });
    return { data: res.data, next_cursor: res.meta?.next_cursor ?? null };
  }

  // --- Identity -----------------------------------------------------

  me(): Promise<{ data: unknown }> {
    return this.request('GET', '/me');
  }

  // --- Messages -----------------------------------------------------

  sendMessage(body: unknown): Promise<{ data: unknown }> {
    // POST /messages dedupes by Idempotency-Key (SPEC 090 Q-27): a repeat
    // with the same key replays the answer instead of sending again.
    return this.request('POST', '/messages', { body });
  }

  // --- Contacts -----------------------------------------------------

  listContacts(query: {
    limit?: number;
    cursor?: string;
    search?: string;
    tag?: string;
    updated_since?: string;
  }): Promise<Paginated<unknown>> {
    return this.list('/contacts', query);
  }

  getContact(id: string): Promise<{ data: unknown }> {
    return this.request('GET', `/contacts/${encodeURIComponent(id)}`);
  }

  createContact(body: unknown): Promise<{ data: unknown }> {
    return this.request('POST', '/contacts', { body });
  }

  updateContact(id: string, body: unknown): Promise<{ data: unknown }> {
    return this.request('PATCH', `/contacts/${encodeURIComponent(id)}`, {
      body,
    });
  }

  deleteContact(id: string): Promise<{ data: unknown }> {
    return this.request('DELETE', `/contacts/${pathSegment(id)}`);
  }

  addContactTags(id: string, tags: string[]): Promise<{ data: unknown }> {
    return this.request('POST', `/contacts/${pathSegment(id)}/tags`, {
      body: { tags },
    });
  }

  /** `tag` is a tag id or name; encoded as one path segment. */
  removeContactTag(id: string, tag: string): Promise<{ data: unknown }> {
    return this.request(
      'DELETE',
      `/contacts/${pathSegment(id)}/tags/${pathSegment(tag)}`
    );
  }

  // --- Account catalogs (account:read) -------------------------------

  listTemplates(query: { channel_id?: string }): Promise<{ data: unknown }> {
    return this.request('GET', '/templates', { query });
  }

  listTags(): Promise<{ data: unknown }> {
    return this.request('GET', '/tags');
  }

  listCustomFields(): Promise<{ data: unknown }> {
    return this.request('GET', '/custom-fields');
  }

  listPipelines(): Promise<{ data: unknown }> {
    return this.request('GET', '/pipelines');
  }

  listMembers(): Promise<{ data: unknown }> {
    return this.request('GET', '/members');
  }

  // --- Forms (SPEC 090 F4) -------------------------------------------

  listForms(query: {
    limit?: number;
    cursor?: string;
    status?: string;
  }): Promise<Paginated<unknown>> {
    return this.list('/forms', query);
  }

  getForm(id: string): Promise<{ data: unknown }> {
    return this.request('GET', `/forms/${pathSegment(id)}`);
  }

  getFormSchema(): Promise<{ data: unknown }> {
    return this.request('GET', '/forms/schema');
  }

  createForm(body: unknown, dryRun?: boolean): Promise<{ data: unknown }> {
    return this.request('POST', '/forms', { body, query: dryRunQuery(dryRun) });
  }

  updateForm(
    id: string,
    body: unknown,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('PUT', `/forms/${pathSegment(id)}`, {
      body,
      query: dryRunQuery(dryRun),
    });
  }

  replaceFormFields(
    id: string,
    fields: unknown[],
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('PUT', `/forms/${pathSegment(id)}/fields`, {
      body: { fields },
      query: dryRunQuery(dryRun),
    });
  }

  /** publish | unpublish | archive | restore. */
  transitionForm(
    id: string,
    transition: 'publish' | 'unpublish' | 'archive' | 'restore',
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('POST', `/forms/${pathSegment(id)}/${transition}`, {
      query: dryRunQuery(dryRun),
    });
  }

  duplicateForm(
    id: string,
    body: { name?: string },
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('POST', `/forms/${pathSegment(id)}/duplicate`, {
      body,
      query: dryRunQuery(dryRun),
    });
  }

  deleteForm(id: string): Promise<{ data: unknown }> {
    return this.request('DELETE', `/forms/${pathSegment(id)}`);
  }

  listFormResponses(
    id: string,
    query: {
      limit?: number;
      cursor?: string;
      status?: string;
      band?: string;
      since?: string;
      contact_id?: string;
    }
  ): Promise<Paginated<unknown>> {
    return this.list(`/forms/${pathSegment(id)}/responses`, query);
  }

  getFormResponse(id: string, responseId: string): Promise<{ data: unknown }> {
    return this.request(
      'GET',
      `/forms/${pathSegment(id)}/responses/${pathSegment(responseId)}`
    );
  }

  deleteFormResponses(
    id: string,
    body: { ids: string[] } | { all: true }
  ): Promise<{ data: unknown }> {
    return this.request('POST', `/forms/${pathSegment(id)}/responses/delete`, {
      body,
      // `all` deletes whatever exists at the time: a repeat would take
      // the responses that arrived in between. A list of ids is safe.
      retry: !('all' in body),
    });
  }

  createFormLink(
    id: string,
    body: { contact_id?: string; source?: string; ttl_days?: number }
  ): Promise<{ data: unknown }> {
    // Each call mints a new link; the route does not dedupe by key.
    return this.request('POST', `/forms/${pathSegment(id)}/links`, {
      body,
      retry: false,
    });
  }

  // --- Flows (SPEC 090 F6) -------------------------------------------

  listFlows(query: {
    limit?: number;
    cursor?: string;
    status?: string;
  }): Promise<Paginated<unknown>> {
    return this.list('/flows', query);
  }

  getFlow(id: string): Promise<{ data: unknown }> {
    return this.request('GET', `/flows/${pathSegment(id)}`);
  }

  getFlowSchema(): Promise<{ data: unknown }> {
    return this.request('GET', '/flows/schema');
  }

  listFlowTemplates(): Promise<{ data: unknown }> {
    return this.request('GET', '/flows/templates');
  }

  listFlowRuns(
    id: string,
    query: { limit?: number; cursor?: string }
  ): Promise<Paginated<unknown>> {
    return this.list(`/flows/${pathSegment(id)}/runs`, query);
  }

  createFlow(body: unknown, dryRun?: boolean): Promise<{ data: unknown }> {
    return this.request('POST', '/flows', { body, query: dryRunQuery(dryRun) });
  }

  updateFlow(
    id: string,
    body: unknown,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('PUT', `/flows/${pathSegment(id)}`, {
      body,
      query: dryRunQuery(dryRun),
    });
  }

  setFlowActive(
    id: string,
    active: boolean,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request(
      'POST',
      `/flows/${pathSegment(id)}/${active ? 'activate' : 'deactivate'}`,
      { query: dryRunQuery(dryRun) }
    );
  }

  deleteFlow(id: string): Promise<{ data: unknown }> {
    return this.request('DELETE', `/flows/${pathSegment(id)}`);
  }

  // --- Automations (SPEC 090 F5) -------------------------------------

  listAutomations(query: {
    limit?: number;
    cursor?: string;
    is_active?: string;
    trigger_type?: string;
  }): Promise<Paginated<unknown>> {
    return this.list('/automations', query);
  }

  getAutomation(id: string): Promise<{ data: unknown }> {
    return this.request('GET', `/automations/${pathSegment(id)}`);
  }

  getAutomationSchema(): Promise<{ data: unknown }> {
    return this.request('GET', '/automations/schema');
  }

  createAutomation(
    body: unknown,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('POST', '/automations', {
      body,
      query: dryRunQuery(dryRun),
    });
  }

  updateAutomation(
    id: string,
    body: unknown,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('PATCH', `/automations/${pathSegment(id)}`, {
      body,
      query: dryRunQuery(dryRun),
    });
  }

  duplicateAutomation(
    id: string,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('POST', `/automations/${pathSegment(id)}/duplicate`, {
      query: dryRunQuery(dryRun),
    });
  }

  setAutomationActive(
    id: string,
    active: boolean,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request(
      'POST',
      `/automations/${pathSegment(id)}/${active ? 'activate' : 'deactivate'}`,
      { query: dryRunQuery(dryRun) }
    );
  }

  deleteAutomation(id: string): Promise<{ data: unknown }> {
    return this.request('DELETE', `/automations/${pathSegment(id)}`);
  }

  // --- AI agent (SPEC 090 F3) ---------------------------------------

  getAgent(): Promise<{ data: unknown }> {
    return this.request('GET', '/agent');
  }

  updateAgent(body: unknown): Promise<{ data: unknown }> {
    return this.request('PATCH', '/agent', { body });
  }

  listPromptVersions(): Promise<Paginated<unknown>> {
    return this.list('/agent/prompt-versions', {});
  }

  restorePromptVersion(id: string): Promise<{ data: unknown }> {
    // Records a prompt version; the route does not dedupe by key.
    return this.request(
      'POST',
      `/agent/prompt-versions/${pathSegment(id)}/restore`,
      { retry: false }
    );
  }

  testAgent(body: unknown): Promise<{ data: unknown }> {
    // A paid model call with no state to dedupe: never repeated.
    return this.request('POST', '/agent/test', {
      body,
      retry: false,
      serverLimitS: 60,
    });
  }

  getAgentTools(): Promise<{ data: unknown }> {
    return this.request('GET', '/agent/tools');
  }

  updateAgentTools(body: unknown): Promise<{ data: unknown }> {
    return this.request('PATCH', '/agent/tools', { body });
  }

  listAgentExamples(query: {
    limit?: number;
    cursor?: string;
    status?: string;
    source?: string;
  }): Promise<Paginated<unknown>> {
    return this.list('/agent/examples', query);
  }

  createAgentExample(body: unknown): Promise<{ data: unknown }> {
    return this.request('POST', '/agent/examples', { body });
  }

  updateAgentExample(id: string, body: unknown): Promise<{ data: unknown }> {
    return this.request('PATCH', `/agent/examples/${pathSegment(id)}`, {
      body,
    });
  }

  deleteAgentExample(id: string): Promise<{ data: unknown }> {
    return this.request('DELETE', `/agent/examples/${pathSegment(id)}`);
  }

  listKnowledgeDocuments(query: {
    limit?: number;
    cursor?: string;
  }): Promise<Paginated<unknown>> {
    return this.list('/knowledge/documents', query);
  }

  getKnowledgeDocument(id: string): Promise<{ data: unknown }> {
    return this.request('GET', `/knowledge/documents/${pathSegment(id)}`);
  }

  createKnowledgeDocument(body: unknown): Promise<{ data: unknown }> {
    return this.request('POST', '/knowledge/documents', {
      body,
      serverLimitS: 300,
    });
  }

  updateKnowledgeDocument(
    id: string,
    body: unknown
  ): Promise<{ data: unknown }> {
    return this.request('PATCH', `/knowledge/documents/${pathSegment(id)}`, {
      body,
      serverLimitS: 300,
    });
  }

  deleteKnowledgeDocument(id: string): Promise<{ data: unknown }> {
    return this.request('DELETE', `/knowledge/documents/${pathSegment(id)}`);
  }

  reindexKnowledgeDocument(id: string): Promise<{ data: unknown }> {
    return this.request(
      'POST',
      `/knowledge/documents/${pathSegment(id)}/reindex`,
      { serverLimitS: 300 }
    );
  }

  searchKnowledge(body: unknown): Promise<{ data: unknown }> {
    return this.request('POST', '/knowledge/search', { body });
  }

  // --- Conversations ------------------------------------------------

  listConversations(query: {
    limit?: number;
    cursor?: string;
    status?: string;
    contact_id?: string;
  }): Promise<Paginated<unknown>> {
    return this.list('/conversations', query);
  }

  getConversation(id: string): Promise<{ data: unknown }> {
    return this.request('GET', `/conversations/${encodeURIComponent(id)}`);
  }

  listConversationMessages(
    id: string,
    query: { limit?: number; cursor?: string }
  ): Promise<Paginated<unknown>> {
    return this.list(
      `/conversations/${encodeURIComponent(id)}/messages`,
      query
    );
  }

  // --- Broadcasts ---------------------------------------------------

  sendBroadcast(body: unknown): Promise<{ data: unknown }> {
    return this.request('POST', '/broadcasts', { body, serverLimitS: 60 });
  }

  getBroadcast(id: string): Promise<{ data: unknown }> {
    return this.request('GET', `/broadcasts/${encodeURIComponent(id)}`);
  }

  // --- Broadcasts: drafts, schedule, send (SPEC 090 F7) --------------

  listBroadcasts(query: {
    limit?: number;
    cursor?: string;
    status?: string;
  }): Promise<Paginated<unknown>> {
    return this.list('/broadcasts', query);
  }

  /** `POST /broadcasts` with `draft: true`: never sends. */
  createBroadcastDraft(
    body: Record<string, unknown>,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('POST', '/broadcasts', {
      body: { ...body, draft: true },
      query: dryRunQuery(dryRun),
      serverLimitS: 60,
    });
  }

  updateBroadcastDraft(
    id: string,
    body: unknown,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('PATCH', `/broadcasts/${pathSegment(id)}`, {
      body,
      query: dryRunQuery(dryRun),
    });
  }

  deleteBroadcastDraft(id: string): Promise<{ data: unknown }> {
    return this.request('DELETE', `/broadcasts/${pathSegment(id)}`);
  }

  cancelBroadcast(id: string): Promise<{ data: unknown }> {
    return this.request('POST', `/broadcasts/${pathSegment(id)}/cancel`);
  }

  scheduleBroadcast(
    id: string,
    body: unknown,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('POST', `/broadcasts/${pathSegment(id)}/schedule`, {
      body,
      query: dryRunQuery(dryRun),
    });
  }

  sendBroadcastDraft(
    id: string,
    body: unknown,
    dryRun?: boolean
  ): Promise<{ data: unknown }> {
    return this.request('POST', `/broadcasts/${pathSegment(id)}/send`, {
      body,
      query: dryRunQuery(dryRun),
      serverLimitS: 300,
    });
  }
}
