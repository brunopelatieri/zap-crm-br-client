// ============================================================
// GET /api/platform/v1/audit — SPEC 091 §5.5 (platform:read)
//
//   `platform_audit_log`, mais nova primeiro. Filtros: `accountId`,
//   `action`; paginação `limit` (1–100, padrão 50) e `cursor` (o
//   `meta.next_cursor` da página anterior). E-mails mascarados no `actor`
//   e no `payload` (decisão do controle na F4a): isto pode chegar ao
//   provedor do modelo pelo MCP.
// ============================================================

import { fail, okList } from '@/lib/api/v1/respond';
import { parseListParams } from '@/lib/api/v1/pagination';
import { isUuid } from '@/lib/api/uuid';
import { platformRoute } from '@/lib/platform/api-v1';
import { listPlatformAudit } from '@/lib/platform/audit-read';

const ACTION_RE = /^[a-z_]+(\.[a-z_]+)*$/;

export const GET = platformRoute('platform:read', async (key, request) => {
  const params = new URL(request.url).searchParams;
  const accountId = params.get('accountId');
  if (accountId !== null && !isUuid(accountId)) {
    return fail('bad_request', "'accountId' must be a UUID", 400);
  }
  const action = params.get('action');
  if (action !== null && (action.length > 64 || !ACTION_RE.test(action))) {
    return fail('bad_request', "'action' must look like 'plan.change'", 400);
  }

  const { limit } = parseListParams(request);
  const result = await listPlatformAudit(key.db, {
    accountId: accountId ?? undefined,
    action: action ?? undefined,
    limit,
    cursor: params.get('cursor'),
  });
  if (!result.ok) return fail('internal', 'Failed to load the audit log', 500);
  return okList(result.items, result.nextCursor);
});
