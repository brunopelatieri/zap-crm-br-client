// GET /api/platform/assistant/threads/[id] — uma conversa e suas mensagens
// (SOMENTE leitura). O texto sai como string: a tela o exibe como texto.
import { getAssistantThread } from '@/lib/platform/assistant/admin/threads-service';
import {
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';

export function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAssistantAdmin(async (ctx) => {
    const { id } = await params;
    return respond(await getAssistantThread(ctx, { id }));
  });
}
