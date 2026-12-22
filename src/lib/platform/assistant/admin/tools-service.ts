// ============================================================
// Ferramentas do assistente da plataforma, lado do console (SPEC 091 A-8,
// §5.3). A LISTA vem do catálogo compartilhado (`diagnostic-tools.ts`, fonte
// única de nomes); `platform_assistant_tools` guarda só o estado: ligada e a
// configuração. Sem linha = desligada (padrão fechado, como a coluna).
//
// Aqui só se liga e desliga. A execução é do widget (F3), com a sessão do
// usuário (RLS), nunca com service_role.
// ============================================================

import { writePlatformAudit } from '@/lib/platform/audit';
import { fail, type ConsoleResult } from '@/lib/platform/console-result';

import {
  isPlatformDiagnosticTool,
  PLATFORM_DIAGNOSTIC_TOOLS,
  type PlatformDiagnosticTool,
} from '../diagnostic-tools';
import {
  findSecretishKey,
  isPlainObject,
  type AssistantAdminCtx,
} from './context';

export const PLATFORM_TOOLS_TABLE = 'platform_assistant_tools';
/** Teto do JSON da configuração de uma ferramenta (o banco só exige objeto). */
export const PLATFORM_TOOL_CONFIG_MAX_CHARS = 2000;

export interface PlatformToolState {
  tool: PlatformDiagnosticTool;
  enabled: boolean;
  config: Record<string, unknown>;
  updated_at: string | null;
}

export async function listAssistantTools(
  ctx: AssistantAdminCtx
): Promise<ConsoleResult<{ tools: PlatformToolState[] }>> {
  const { data, error } = await ctx.db
    .from(PLATFORM_TOOLS_TABLE)
    .select('tool, enabled, config, updated_at');
  if (error) return fail(500, 'internal_error', 'Failed to load the tools');
  const rows = new Map(
    (
      (data ?? []) as {
        tool: string;
        enabled: boolean;
        config: unknown;
        updated_at: string | null;
      }[]
    ).map((r) => [r.tool, r])
  );
  return {
    ok: true,
    data: {
      tools: PLATFORM_DIAGNOSTIC_TOOLS.map((tool) => {
        const row = rows.get(tool);
        return {
          tool,
          enabled: row?.enabled === true,
          config: isPlainObject(row?.config) ? row.config : {},
          updated_at: row?.updated_at ?? null,
        };
      }),
    },
  };
}

export interface ToolPatch {
  tool: PlatformDiagnosticTool;
  enabled?: boolean;
  config?: Record<string, unknown>;
}

export function parseToolPatch(body: unknown): ConsoleResult<ToolPatch> {
  if (!isPlainObject(body)) {
    return fail(400, 'bad_request', 'Request body must be a JSON object');
  }
  for (const key of Object.keys(body)) {
    if (key !== 'tool' && key !== 'enabled' && key !== 'config') {
      return fail(400, 'bad_request', `'${key}' is not a known field`);
    }
  }
  if (typeof body.tool !== 'string' || !isPlatformDiagnosticTool(body.tool)) {
    return fail(
      400,
      'unknown_tool',
      `'tool' must be one of: ${PLATFORM_DIAGNOSTIC_TOOLS.join(', ')}`
    );
  }
  if (body.enabled === undefined && body.config === undefined) {
    return fail(
      400,
      'bad_request',
      "Nothing to update: send 'enabled' and/or 'config'"
    );
  }
  const patch: ToolPatch = { tool: body.tool };
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') {
      return fail(400, 'bad_request', "'enabled' must be a boolean");
    }
    patch.enabled = body.enabled;
  }
  if (body.config !== undefined) {
    if (!isPlainObject(body.config)) {
      return fail(400, 'bad_request', "'config' must be a JSON object");
    }
    if (JSON.stringify(body.config).length > PLATFORM_TOOL_CONFIG_MAX_CHARS) {
      return fail(
        400,
        'bad_request',
        `'config' is over ${PLATFORM_TOOL_CONFIG_MAX_CHARS} characters`
      );
    }
    // F4B-10: a API aceita e devolve este objeto livre; nada o lê hoje, mas
    // credencial não entra por aqui (a chave do provedor é só do console).
    const secretish = findSecretishKey(body.config);
    if (secretish) {
      return fail(
        400,
        'key_not_accepted',
        `'config' cannot hold credentials: '${secretish}' is not accepted here.`
      );
    }
    patch.config = body.config;
  }
  return { ok: true, data: patch };
}

export async function updateAssistantTool(
  ctx: AssistantAdminCtx,
  patch: ToolPatch
): Promise<ConsoleResult<{ tool: PlatformToolState }>> {
  const row: Record<string, unknown> = { tool: patch.tool };
  if (patch.enabled !== undefined) row.enabled = patch.enabled;
  if (patch.config !== undefined) row.config = patch.config;
  const { data, error } = await ctx.db
    .from(PLATFORM_TOOLS_TABLE)
    .upsert(row, { onConflict: 'tool' })
    .select('tool, enabled, config, updated_at')
    .single();
  if (error || !data) {
    return fail(500, 'internal_error', 'Failed to save the tool');
  }
  const saved = data as {
    tool: PlatformDiagnosticTool;
    enabled: boolean;
    config: unknown;
    updated_at: string | null;
  };
  await writePlatformAudit(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.tool.update',
    // A configuração fica na tabela; a auditoria só diz que mudou.
    payload: {
      tool: patch.tool,
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      configChanged: patch.config !== undefined,
    },
  });
  return {
    ok: true,
    data: {
      tool: {
        tool: saved.tool,
        enabled: saved.enabled === true,
        config: isPlainObject(saved.config) ? saved.config : {},
        updated_at: saved.updated_at ?? null,
      },
    },
  };
}
