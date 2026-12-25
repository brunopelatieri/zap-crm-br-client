// ============================================================
// Rótulo das versões do prompt na aba Qualidade e na exportação (SPEC 093
// §5.8, §5.11): `v1` é a mais antiga. `platform_assistant_prompts` só
// cresce (115), então o número de uma versão não muda.
// ============================================================

import type { AssistantAdminCtx } from './context';
import { PROMPT_VERSIONS_TABLE } from '../prompt-version';

/** Teto de leitura; uma página do PostgREST. */
const MAX_VERSIONS = 1000;

/** `id` → `vN`, na ordem em que foram gravadas. Lança se o banco falhar. */
export async function loadPromptVersionLabels(
  ctx: AssistantAdminCtx
): Promise<Map<string, string>> {
  const { data, error } = await ctx.db
    .from(PROMPT_VERSIONS_TABLE)
    .select('id')
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(MAX_VERSIONS);
  if (error) throw error;
  return new Map(
    ((data ?? []) as { id: string }[]).map((r, i) => [r.id, `v${i + 1}`])
  );
}
