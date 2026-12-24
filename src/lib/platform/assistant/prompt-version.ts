// ============================================================
// Qual versão do prompt respondeu (SPEC 093 E-15).
//
// O texto em vigor mora em `platform_assistant_config.system_prompt`, sem o
// id da versão. A última linha de `platform_assistant_prompts` é a dele,
// exceto quando a gravação da versão falhou depois da do texto: por isso o
// texto é comparado, e na dúvida o id é null (nunca o de outra versão).
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { promptChanged } from '@/lib/ai/prompt-versions';

export const PROMPT_VERSIONS_TABLE = 'platform_assistant_prompts';

/** Id da versão em vigor, ou null. Melhor esforço: nunca lança. */
export async function loadPromptVersionId(
  db: Pick<SupabaseClient, 'from'>,
  systemPrompt: string | null
): Promise<string | null> {
  try {
    const { data, error } = await db
      .from(PROMPT_VERSIONS_TABLE)
      .select('id, system_prompt')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as { id: string; system_prompt: string };
    return promptChanged(row.system_prompt, systemPrompt) ? null : row.id;
  } catch {
    return null;
  }
}
