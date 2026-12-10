/**
 * Leitura do catálogo de planos pelo console (SPEC 062 §6, §7.4).
 *
 * Extraída, sem mudar comportamento, de `GET /api/platform/plans` (SPEC
 * 091 F4a), que `GET /api/platform/v1/plans` também chama. Catálogo
 * inteiro, inclusive planos privados e inativos: a visão do operador,
 * não a pública de `/api/account/plan`.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export async function listPlansCatalog(
  db: SupabaseClient
): Promise<{ ok: true; plans: unknown[] } | { ok: false }> {
  const { data, error } = await db
    .from('plans')
    .select('*')
    .order('sort_order', { ascending: true });

  if (error) {
    console.error('[platform/catalog] plans fetch error:', error);
    return { ok: false };
  }
  return { ok: true, plans: data ?? [] };
}
