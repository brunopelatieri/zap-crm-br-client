// ============================================================
// GET/POST /api/platform/assistant/knowledge/documents — base de
// conhecimento do PRODUTO (SPEC 091 A-7, §5.3).
//
//   GET   lista (sem o corpo; o `[id]` devolve o texto).
//   POST  texto, perguntas e respostas (`faq`) ou URL, com `audience`
//         (`all` ou lista de `plans.code`). Arquivo: `/upload`.
//
// O documento nasce `pending` e a resposta sai na hora; fatiar e gerar
// embeddings roda em `after()` (e o cron retoma o que sobrar).
// ============================================================

import {
  createPlatformDocument,
  listPlatformDocuments,
  parsePlatformKbCreate,
} from '@/lib/platform/assistant/admin/knowledge-service';
import {
  readJson,
  respond,
  schedulePlatformIndexing,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';
import { toResponse } from '@/lib/platform/console-result';

// `after()` indexa fora da requisição, dentro deste teto.
export const maxDuration = 300;

export function GET() {
  return withAssistantAdmin(async (ctx) =>
    respond(await listPlatformDocuments(ctx))
  );
}

export function POST(request: Request) {
  return withAssistantAdmin(
    async (ctx) => {
      const input = parsePlatformKbCreate(await readJson(request));
      if (!input.ok) return toResponse(input);
      return respond(await createPlatformDocument(ctx, input.data), (doc) =>
        schedulePlatformIndexing([doc.id])
      );
    },
    { rateLimit: true }
  );
}
