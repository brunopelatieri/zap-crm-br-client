/**
 * Filtros da lista de contas a partir da query string (SPEC 062 §7.2).
 *
 * Extraído, sem mudar comportamento, de `GET /api/platform/accounts`
 * (SPEC 091 F4a), que `GET /api/platform/v1/accounts` também usa. Puro.
 */

import type { AccountPlanStatus } from '@/lib/plans/types';

import type { AccountListFilters } from './accounts';

const VALID_STATUSES = new Set<AccountPlanStatus>([
  'trialing',
  'active',
  'past_due',
  'suspended',
  'canceled',
]);

export function parseAccountListQuery(
  params: URLSearchParams
): { ok: true; filters: AccountListFilters } | { ok: false; error: string } {
  const status = params.get('status');
  if (status !== null && !VALID_STATUSES.has(status as AccountPlanStatus)) {
    return { ok: false, error: 'Invalid status' };
  }

  const page = Number(params.get('page') ?? '1');
  const pageSize = Number(params.get('pageSize') ?? '25');

  return {
    ok: true,
    filters: {
      q: params.get('q') ?? undefined,
      planCode: params.get('plan') ?? undefined,
      status: (status as AccountPlanStatus) ?? undefined,
      blocked:
        params.get('blocked') === 'true'
          ? true
          : params.get('blocked') === 'false'
            ? false
            : undefined,
      expiringInDays: params.has('expiringInDays')
        ? Number(params.get('expiringInDays'))
        : undefined,
      expired: params.get('expired') === 'true',
      overage: params.get('overage') === 'true',
      page: Number.isFinite(page) && page > 0 ? page : 1,
      pageSize:
        Number.isFinite(pageSize) && pageSize > 0
          ? Math.min(pageSize, 100)
          : 25,
    },
  };
}
