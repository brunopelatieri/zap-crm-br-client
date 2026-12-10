// POST /api/platform/assistant/knowledge/documents/[id]/reindex — volta um
// documento a `pending` e agenda a indexação (SPEC 091 §5.3).
import { reindexPlatformDocument } from '@/lib/platform/assistant/admin/knowledge-service';
import {
  respond,
  schedulePlatformIndexing,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';

export const maxDuration = 300;

export function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAssistantAdmin(
    async (ctx) => {
      const { id } = await params;
      return respond(await reindexPlatformDocument(ctx, { id }), () =>
        schedulePlatformIndexing([id])
      );
    },
    { rateLimit: true }
  );
}
