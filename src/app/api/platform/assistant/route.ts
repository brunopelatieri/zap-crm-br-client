// ============================================================
// GET/PATCH /api/platform/assistant — SPEC 091 §5.3 (F2)
//
//   GET    estado MASCARADO da configuração (`hasKey`, nunca a chave) e
//          o prompt vivo. Só o proprietário recebe o `systemPrompt`.
//   PATCH  provedor, modelo, chaves (cifradas), embeddings, orçamento
//          diário, opções do provedor e o interruptor.
//
// `requirePlatformOwner()` primeiro (404 para qualquer outro); regra em
// `admin/config-service.ts`, que audita cada mudança.
// ============================================================

import {
  getAssistantAdminState,
  parseAssistantConfigPatch,
  updateAssistantConfig,
} from '@/lib/platform/assistant/admin/config-service';
import {
  readJson,
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { fail, toResponse } from '@/lib/platform/console-result';

export function GET() {
  return withAssistantAdmin(async (ctx) => {
    try {
      return respond({
        ok: true,
        data: { state: await getAssistantAdminState(ctx) },
      });
    } catch {
      return toResponse(
        fail(500, 'internal_error', 'Failed to load the configuration')
      );
    }
  });
}

export function PATCH(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const patch = parseAssistantConfigPatch(await readJson(request));
      if (!patch.ok) return toResponse(patch);
      return respond(await updateAssistantConfig(ctx, patch.data));
    },
    { rateLimit: true }
  );
}
