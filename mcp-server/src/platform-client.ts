// ============================================================
// Platform API client (SPEC 091 F4a) — `/api/platform/v1`.
//
// The owner's API over every account of the instance: overview,
// accounts, plans, plan requests, audit, and the account writes the
// owner console already does (block, unblock, plan, due date, manual
// payment, resolve a request). Same envelope, retries and timeouts as
// the account API: it reuses WacrmClient's transport with another path
// prefix and another key (ZAPCRM_PLATFORM_KEY).
//
// Only the methods below exist. There is no delete of an account, a
// user or a member, and there never will be (SPEC 091 A-19): the API
// has no such route and registration.test.ts fails if a tool appears.
// ============================================================

import {
  WacrmClient,
  pathSegment,
  type ClientOptions,
  type RequestOptions,
} from './client.js';
import type { Config } from './config.js';

/** WacrmClient's transport pointed at the platform API. */
class PlatformTransport extends WacrmClient {
  call<T>(method: string, path: string, options?: RequestOptions) {
    return this.request<T>(method, path, options);
  }
}

export interface AccountListQuery {
  q?: string;
  plan?: string;
  status?: string;
  blocked?: boolean;
  expiringInDays?: number;
  expired?: boolean;
  overage?: boolean;
  page?: number;
  pageSize?: number;
}

export class PlatformClient {
  private readonly http: PlatformTransport;

  constructor(
    config: Pick<Config, 'baseUrl'> &
      Partial<Pick<Config, 'timeoutMs'>> & { platformKey: string },
    options: Omit<ClientOptions, 'apiPrefix'> = {}
  ) {
    this.http = new PlatformTransport(
      {
        baseUrl: config.baseUrl,
        apiKey: config.platformKey,
        timeoutMs: config.timeoutMs,
      },
      { ...options, apiPrefix: '/api/platform/v1' }
    );
  }

  // --- Reads (platform:read) -----------------------------------------

  summary(): Promise<{ data: unknown }> {
    return this.http.call('GET', '/summary');
  }

  listAccounts(query: AccountListQuery): Promise<{ data: unknown }> {
    const flag = (v: boolean | undefined) =>
      v === undefined ? undefined : String(v);
    return this.http.call('GET', '/accounts', {
      query: {
        q: query.q,
        plan: query.plan,
        status: query.status,
        blocked: flag(query.blocked),
        expiringInDays: query.expiringInDays,
        expired: query.expired ? 'true' : undefined,
        overage: query.overage ? 'true' : undefined,
        page: query.page,
        pageSize: query.pageSize,
      },
    });
  }

  getAccount(id: string): Promise<{ data: unknown }> {
    return this.http.call('GET', `/accounts/${pathSegment(id)}`);
  }

  listPlans(): Promise<{ data: unknown }> {
    return this.http.call('GET', '/plans');
  }

  listPlanRequests(status?: string): Promise<{ data: unknown }> {
    return this.http.call('GET', '/requests', { query: { status } });
  }

  getPlanRequest(id: string): Promise<{ data: unknown }> {
    return this.http.call('GET', `/requests/${pathSegment(id)}`);
  }

  async listAudit(query: {
    accountId?: string;
    action?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{ data: unknown; next_cursor: string | null }> {
    const res = await this.http.call<unknown>('GET', '/audit', { query });
    return { data: res.data, next_cursor: res.meta?.next_cursor ?? null };
  }

  // --- Account writes (platform:accounts:write) ----------------------
  // Each one is idempotent by nature (block/unblock/plan/due date set a
  // fixed state; a payment is deduped by its paymentRef) except
  // resolving a request, which is never repeated.

  blockAccount(id: string, reason?: string): Promise<{ data: unknown }> {
    return this.http.call('POST', `/accounts/${pathSegment(id)}/block`, {
      body: reason ? { reason } : {},
    });
  }

  unblockAccount(id: string): Promise<{ data: unknown }> {
    return this.http.call('POST', `/accounts/${pathSegment(id)}/unblock`, {
      body: {},
    });
  }

  changeAccountPlan(id: string, body: unknown): Promise<{ data: unknown }> {
    return this.http.call('PUT', `/accounts/${pathSegment(id)}/plan`, {
      body,
    });
  }

  setAccountPeriodEnd(id: string, body: unknown): Promise<{ data: unknown }> {
    return this.http.call(
      'PUT',
      `/accounts/${pathSegment(id)}/billing/period-end`,
      { body }
    );
  }

  recordManualPayment(id: string, body: unknown): Promise<{ data: unknown }> {
    return this.http.call(
      'POST',
      `/accounts/${pathSegment(id)}/billing/payments`,
      { body }
    );
  }

  resolvePlanRequest(id: string, body: unknown): Promise<{ data: unknown }> {
    return this.http.call('PATCH', `/requests/${pathSegment(id)}`, {
      body,
      retry: false,
    });
  }
}
