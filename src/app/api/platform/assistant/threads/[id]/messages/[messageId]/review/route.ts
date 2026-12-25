// PUT /api/platform/assistant/threads/{id}/messages/{messageId}/review
// Body: { verdict: 'approved' | 'rejected' | null, ideal_answer?: string }
// Só respostas do assistente; `null` retira a marca (SPEC 093 §5.8). Só no
// console: não existe na API de plataforma nem no MCP.
import {
  parseReviewInput,
  setMessageReview,
} from '@/lib/platform/assistant/admin/review-service';
import {
  readJson,
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

export function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string; messageId: string }> }
) {
  return withAssistantAdmin(
    async (ctx) => {
      const { id, messageId } = await params;
      const input = parseReviewInput(await readJson(request));
      if (!input.ok) return toResponse(input);
      return respond(
        await setMessageReview(ctx, {
          threadId: id,
          messageId,
          input: input.data,
        })
      );
    },
    { rateLimit: true }
  );
}
