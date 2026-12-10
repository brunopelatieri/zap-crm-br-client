// ============================================================
// GET /api/platform/v1/summary — SPEC 091 §5.5 (platform:read)
//
//   Os números da visão geral do console, pela MESMA `loadPlatformSummary`
//   de `GET /api/platform/summary`. Contrato: docs/platform-api.md.
// ============================================================

import { fail, ok } from '@/lib/api/v1/respond';
import { platformRoute } from '@/lib/platform/api-v1';
import { loadPlatformSummary } from '@/lib/platform/summary-load';

export const GET = platformRoute('platform:read', async (key) => {
  const result = await loadPlatformSummary(key.db);
  if (!result.ok) return fail('internal', 'Internal server error', 500);
  return ok({ quotasEnforced: result.quotasEnforced, summary: result.summary });
});
