// POST /api/platform/assistant/knowledge/documents/reindex — volta TODOS os
// documentos (menos os em indexação) a `pending` e indexa o primeiro lote;
// o resto fica para o cron. Use depois de trocar o provedor ou a chave de
// embeddings.
import { reindexAllPlatformDocuments } from '@/lib/platform/assistant/admin/knowledge-service';
import {
  respond,
  schedulePlatformIndexing,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';

export const maxDuration = 300;

export function POST() {
  return withAssistantAdmin(
    async (ctx) =>
      respond(await reindexAllPlatformDocuments(ctx), ({ ids }) =>
        schedulePlatformIndexing(ids)
      ),
    { rateLimit: true }
  );
}
