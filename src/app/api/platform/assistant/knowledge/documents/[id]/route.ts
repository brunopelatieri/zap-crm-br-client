// ============================================================
// GET/PATCH/DELETE /api/platform/assistant/knowledge/documents/[id]
// (SPEC 091 A-7, §5.3). DELETE apaga SÓ o documento da base do assistente
// (trechos em cascata); não toca conta, usuário nem membro (A-19).
// ============================================================

import {
  deletePlatformDocument,
  getPlatformDocument,
  parsePlatformKbPatch,
  updatePlatformDocument,
} from '@/lib/platform/assistant/admin/knowledge-service';
import {
  readJson,
  respond,
  schedulePlatformIndexing,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

export function GET(_request: Request, { params }: Ctx) {
  return withAssistantAdmin(async (ctx) => {
    const { id } = await params;
    return respond(await getPlatformDocument(ctx, { id }));
  });
}

export function PATCH(request: Request, { params }: Ctx) {
  return withAssistantAdmin(
    async (ctx) => {
      const { id } = await params;
      const patch = parsePlatformKbPatch(await readJson(request));
      if (!patch.ok) return toResponse(patch);
      return respond(
        await updatePlatformDocument(ctx, { id, patch: patch.data }),
        ({ reindex }) => {
          if (reindex) schedulePlatformIndexing([id]);
        }
      );
    },
    { rateLimit: true }
  );
}

export function DELETE(_request: Request, { params }: Ctx) {
  return withAssistantAdmin(
    async (ctx) => {
      const { id } = await params;
      return respond(await deletePlatformDocument(ctx, { id }));
    },
    { rateLimit: true }
  );
}
