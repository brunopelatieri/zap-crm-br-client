// POST /api/platform/assistant/prompt-versions/[id]/restore — restaura uma
// versão (grava uma versão NOVA; o histórico só cresce). SPEC 091 §5.3.
import { restorePromptVersion } from '@/lib/platform/assistant/admin/prompt-service';
import {
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';

export function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAssistantAdmin(
    async (ctx) => {
      const { id } = await params;
      return respond(await restorePromptVersion(ctx, { id }));
    },
    { rateLimit: true }
  );
}
