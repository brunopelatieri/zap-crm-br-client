// GET /api/platform/v1/assistant/threads/{id} — platform:assistant:read
// Uma conversa e as suas mensagens (texto já mascarado, SOMENTE leitura), sem
// o nome de quem perguntou. A `getAssistantThread` do console.

import { ok } from '@/lib/api/v1/respond';
import {
  fromConsoleResult,
  notFound,
  platformRoute,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { toV1Thread } from '@/lib/platform/assistant/admin/api-v1-service';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import { getAssistantThread } from '@/lib/platform/assistant/admin/threads-service';

export const GET = platformRoute<{ id: string }>(
  'platform:assistant:read',
  async (key, _request, params) => {
    const id = uuidOr404(params.id);
    if (!id) return notFound('Conversation not found');
    const result = await getAssistantThread(apiAdminCtx(key), { id });
    if (!result.ok) return fromConsoleResult(result);
    return ok({
      thread: toV1Thread(result.data.thread),
      messages: result.data.messages,
    });
  }
);
