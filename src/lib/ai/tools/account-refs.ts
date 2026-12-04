import type { SupabaseClient } from '@supabase/supabase-js';

import { referencedIds } from './config';
import type { ToolsConfig } from './types';

// ============================================================
// Do the ids a tools config points at belong to the account? (SPEC 089 F5;
// shared with the public API in SPEC 090 F3.) Funnels, stages, tags and
// custom fields of another account must never land in an allow-list.
// Works with the session client (RLS) and with service_role: every query
// filters the account itself.
// ============================================================

type RefTable = 'pipelines' | 'tags' | 'custom_fields' | 'pipeline_stages';

/**
 * Ids of `table` (restricted to the account) among `ids`: the ones that DO
 * exist in this account; null when the lookup failed. `pipeline_stages`
 * has no `account_id`, so its check goes through the account's funnels.
 */
async function idsInAccount(
  db: SupabaseClient,
  accountId: string,
  table: RefTable,
  ids: string[]
): Promise<Set<string> | null> {
  if (ids.length === 0) return new Set();
  if (table === 'pipeline_stages') {
    const { data: pipes, error: pErr } = await db
      .from('pipelines')
      .select('id')
      .eq('account_id', accountId);
    if (pErr) return null;
    const pipelineIds = ((pipes ?? []) as { id: string }[]).map((p) => p.id);
    if (pipelineIds.length === 0) return new Set();
    const { data, error } = await db
      .from('pipeline_stages')
      .select('id')
      .in('pipeline_id', pipelineIds)
      .in('id', ids);
    if (error) return null;
    return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
  }
  const { data, error } = await db
    .from(table)
    .select('id')
    .eq('account_id', accountId)
    .in('id', ids);
  if (error) return null;
  return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
}

/**
 * The ids of `config` that are NOT rows of this account, or null when a
 * lookup failed (the caller refuses: never store an unchecked list).
 */
export async function toolRefsOutsideAccount(
  db: SupabaseClient,
  accountId: string,
  config: ToolsConfig
): Promise<string[] | null> {
  const refs = referencedIds(config);
  const checks = await Promise.all([
    idsInAccount(db, accountId, 'pipelines', refs.pipelines),
    idsInAccount(db, accountId, 'pipeline_stages', refs.stages),
    idsInAccount(db, accountId, 'tags', refs.tags),
    idsInAccount(db, accountId, 'custom_fields', refs.customFields),
  ]);
  if (checks.some((c) => c === null)) return null;
  const [pipelines, stages, tags, customFields] = checks as Set<string>[];
  return [
    ...refs.pipelines.filter((id) => !pipelines.has(id)),
    ...refs.stages.filter((id) => !stages.has(id)),
    ...refs.tags.filter((id) => !tags.has(id)),
    ...refs.customFields.filter((id) => !customFields.has(id)),
  ];
}
