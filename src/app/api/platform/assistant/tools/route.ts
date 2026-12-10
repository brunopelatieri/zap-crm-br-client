// GET/PATCH /api/platform/assistant/tools — ferramentas de diagnóstico
// (SPEC 091 A-8, §5.3). A lista vem do catálogo compartilhado; o estado
// (ligada, configuração) de `platform_assistant_tools`. A execução é da F3.
import {
  listAssistantTools,
  parseToolPatch,
  updateAssistantTool,
} from '@/lib/platform/assistant/admin/tools-service';
import {
  readJson,
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function GET() {
  return withAssistantAdmin(async (ctx) =>
    respond(await listAssistantTools(ctx))
  );
}

export function PATCH(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const patch = parseToolPatch(await readJson(request));
      if (!patch.ok) return toResponse(patch);
      return respond(await updateAssistantTool(ctx, patch.data));
    },
    { rateLimit: true }
  );
}
