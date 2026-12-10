// ============================================================
// GET /api/platform/v1/plans — SPEC 091 §5.5 (platform:read)
//
//   O catálogo inteiro (inclusive privados e inativos), pela MESMA
//   `listPlansCatalog` de `GET /api/platform/plans`. Somente leitura:
//   editar o catálogo continua só pelo console.
// ============================================================

import { fail, ok } from '@/lib/api/v1/respond';
import { platformRoute } from '@/lib/platform/api-v1';
import { listPlansCatalog } from '@/lib/platform/catalog-read';

export const GET = platformRoute('platform:read', async (key) => {
  const result = await listPlansCatalog(key.db);
  if (!result.ok) return fail('internal', 'Failed to load plans', 500);
  return ok({ plans: result.plans });
});
