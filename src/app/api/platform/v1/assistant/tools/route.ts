// GET   /api/platform/v1/assistant/tools — platform:assistant:read
// PATCH /api/platform/v1/assistant/tools — platform:assistant:config
// Ferramentas de diagnóstico do assistente (A-8): estado e configuração.
// Corpo do PATCH: `{ tool, enabled?, config? }`. As funções do console.

import {
  enforceAdminBucket,
  fromConsoleResult,
  platformRoute,
  readJson,
} from '@/lib/platform/api-v1';
import { logRefusedWrite } from '@/lib/platform/assistant/admin/api-v1-service';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  listAssistantTools,
  parseToolPatch,
  updateAssistantTool,
} from '@/lib/platform/assistant/admin/tools-service';

export const GET = platformRoute('platform:assistant:read', async (key) =>
  fromConsoleResult(await listAssistantTools(apiAdminCtx(key)))
);

export const PATCH = platformRoute(
  'platform:assistant:config',
  async (key, request) => {
    enforceAdminBucket(key);
    const patch = parseToolPatch(await readJson(request));
    if (!patch.ok) {
      logRefusedWrite(key.actor, 'PATCH /assistant/tools', patch);
      return fromConsoleResult(patch);
    }
    return fromConsoleResult(
      await updateAssistantTool(apiAdminCtx(key), patch.data)
    );
  }
);
