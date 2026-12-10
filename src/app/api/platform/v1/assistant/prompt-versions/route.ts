// GET /api/platform/v1/assistant/prompt-versions — platform:assistant:read
// Versões do prompt (a mais nova primeiro), pela `listPromptVersions` do console.

import { fromConsoleResult, platformRoute } from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import { listPromptVersions } from '@/lib/platform/assistant/admin/prompt-service';

export const GET = platformRoute('platform:assistant:read', async (key) =>
  fromConsoleResult(await listPromptVersions(apiAdminCtx(key)))
);
