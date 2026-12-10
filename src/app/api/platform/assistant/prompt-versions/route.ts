// GET /api/platform/assistant/prompt-versions — versões do prompt (SPEC 091 §5.3).
import { listPromptVersions } from '@/lib/platform/assistant/admin/prompt-service';
import {
  respond,
  withAssistantAdmin,
} from '@/lib/platform/assistant/admin/route';

export function GET() {
  return withAssistantAdmin(async (ctx) =>
    respond(await listPromptVersions(ctx))
  );
}
