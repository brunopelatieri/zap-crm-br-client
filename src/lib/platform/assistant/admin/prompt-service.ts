// ============================================================
// Prompt do assistente da plataforma, com versões (SPEC 091 §5.3, F2).
//
// O texto vivo fica em `platform_assistant_config.system_prompt`; cada
// mudança acrescenta uma linha em `platform_assistant_prompts` (só cresce,
// como `ai_prompt_versions` da SPEC 089). Restaurar grava uma versão NOVA.
//
// O prompt é conteúdo do proprietário: sai só pelas rotas do console
// (`requirePlatformOwner()`) e, na F4b, pela chave de plataforma. A
// auditoria guarda o tamanho e o id da versão, nunca o texto.
// ============================================================

import { normalizePrompt, promptChanged } from '@/lib/ai/prompt-versions';
import { isUuid } from '@/lib/api/uuid';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';
import { writePlatformAudit } from '@/lib/platform/audit';

import { PLATFORM_ASSISTANT_CONFIG_TABLE } from '../config';
import { PROMPT_VERSIONS_TABLE } from '../prompt-version';
import { isPlainObject, type AssistantAdminCtx } from './context';
import {
  PLATFORM_PROMPT_MAX_CHARS,
  PLATFORM_PROMPT_NOTE_MAX_CHARS,
} from './shared';

export { PLATFORM_PROMPT_MAX_CHARS, PLATFORM_PROMPT_NOTE_MAX_CHARS };
export { PROMPT_VERSIONS_TABLE };

/** Quantas versões a lista devolve (mesmo teto da conta). */
export const PLATFORM_PROMPT_VERSIONS_LIMIT = 50;

export interface PlatformPromptVersion {
  id: string;
  system_prompt: string;
  note: string | null;
  source: 'console' | 'api';
  created_by: string | null;
  created_at: string;
}

const VERSION_COLUMNS =
  'id, system_prompt, note, source, created_by, created_at';

function sourceOf(actor: string): 'console' | 'api' {
  return actor.startsWith('api:') ? 'api' : 'console';
}

export async function listPromptVersions(
  ctx: AssistantAdminCtx
): Promise<ConsoleResult<{ versions: PlatformPromptVersion[] }>> {
  const { data, error } = await ctx.db
    .from(PROMPT_VERSIONS_TABLE)
    .select(VERSION_COLUMNS)
    .order('created_at', { ascending: false })
    .limit(PLATFORM_PROMPT_VERSIONS_LIMIT);
  if (error) {
    return fail(500, 'internal_error', 'Failed to load the prompt versions');
  }
  return {
    ok: true,
    data: { versions: (data ?? []) as unknown as PlatformPromptVersion[] },
  };
}

export interface PromptInput {
  system_prompt: string;
  note?: string | null;
}

export function parsePromptInput(body: unknown): ConsoleResult<PromptInput> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (key !== 'system_prompt' && key !== 'note') {
      return fail(400, 'bad_request', `'${key}' is not a known field`);
    }
  }
  if (typeof body.system_prompt !== 'string') {
    return fail(400, 'bad_request', "'system_prompt' must be a string");
  }
  if (body.system_prompt.length > PLATFORM_PROMPT_MAX_CHARS) {
    return fail(
      400,
      'prompt_too_long',
      `'system_prompt' is over ${PLATFORM_PROMPT_MAX_CHARS} characters`
    );
  }
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') {
      return fail(400, 'bad_request', "'note' must be a string");
    }
  }
  const note =
    typeof body.note === 'string' && body.note.trim()
      ? body.note.trim().slice(0, PLATFORM_PROMPT_NOTE_MAX_CHARS)
      : null;
  return { ok: true, data: { system_prompt: body.system_prompt, note } };
}

async function currentPrompt(ctx: AssistantAdminCtx): Promise<string | null> {
  const { data, error } = await ctx.db
    .from(PLATFORM_ASSISTANT_CONFIG_TABLE)
    .select('system_prompt')
    .eq('id', true)
    .maybeSingle();
  if (error) throw error;
  return (
    ((data as { system_prompt: string | null } | null) ?? null)
      ?.system_prompt ?? null
  );
}

async function writePrompt(
  ctx: AssistantAdminCtx,
  prompt: string | null,
  note: string | null,
  action: 'assistant.prompt.update' | 'assistant.prompt.restore',
  extra: Record<string, unknown> = {}
): Promise<ConsoleResult<{ changed: boolean; version_id: string | null }>> {
  let previous: string | null;
  try {
    previous = await currentPrompt(ctx);
  } catch {
    return fail(500, 'internal_error', 'Failed to load the prompt');
  }
  if (!promptChanged(previous, prompt)) {
    return { ok: true, data: { changed: false, version_id: null } };
  }

  const { error } = await ctx.db
    .from(PLATFORM_ASSISTANT_CONFIG_TABLE)
    .upsert(
      { id: true, system_prompt: prompt, updated_by: ctx.actor },
      { onConflict: 'id' }
    );
  if (error) {
    return fail(500, 'internal_error', 'Failed to save the prompt');
  }

  // A linha de versão é o histórico: se falhar, o prompt JÁ foi gravado —
  // melhor avisar nos logs do que desfazer uma mudança confirmada.
  const { data: version, error: versionErr } = await ctx.db
    .from(PROMPT_VERSIONS_TABLE)
    .insert({
      system_prompt: normalizePrompt(prompt),
      note,
      source: sourceOf(ctx.actor),
      created_by: ctx.actor,
    })
    .select('id')
    .single();
  if (versionErr) {
    console.error(
      '[platform assistant] prompt version not recorded (code',
      versionErr.code ?? 'unknown',
      ')'
    );
  }
  const versionId = (version as { id: string } | null)?.id ?? null;

  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action,
    payload: {
      versionId,
      chars: normalizePrompt(prompt).length,
      ...extra,
    },
  });
  return { ok: true, data: { changed: true, version_id: versionId } };
}

/** Salva o prompt vivo; só acrescenta versão se o texto mudou. */
export async function updatePrompt(
  ctx: AssistantAdminCtx,
  input: PromptInput
): Promise<ConsoleResult<{ changed: boolean; version_id: string | null }>> {
  const text = normalizePrompt(input.system_prompt);
  return writePrompt(
    ctx,
    text === '' ? null : text,
    input.note ?? null,
    'assistant.prompt.update'
  );
}

/** Restaura uma versão antiga: o texto volta a valer e vira uma versão nova. */
export async function restorePromptVersion(
  ctx: AssistantAdminCtx,
  input: { id: string }
): Promise<ConsoleResult<{ changed: boolean; version_id: string | null }>> {
  if (!isUuid(input.id)) return fail(404, 'not_found', 'Version not found');
  const { data, error } = await ctx.db
    .from(PROMPT_VERSIONS_TABLE)
    .select('id, system_prompt')
    .eq('id', input.id)
    .maybeSingle();
  if (error) {
    return fail(500, 'internal_error', 'Failed to load the version');
  }
  const row = data as { id: string; system_prompt: string } | null;
  if (!row) return fail(404, 'not_found', 'Version not found');
  const text = normalizePrompt(row.system_prompt);
  return writePrompt(
    ctx,
    text === '' ? null : text,
    `Restored from ${row.id}`,
    'assistant.prompt.restore',
    { restoredFrom: row.id }
  );
}
