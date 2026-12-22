// POST /api/platform/v1/assistant/prompt-versions/{id}/restore —
// platform:assistant:content. Restaura uma versão: o texto volta a valer e vira
// uma versão NOVA (o histórico só cresce). A `restorePromptVersion` do console.

import {
  enforceAdminBucket,
  fromConsoleResult,
  notFound,
  platformRoute,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import { restorePromptVersion } from '@/lib/platform/assistant/admin/prompt-service';

export const POST = platformRoute<{ id: string }>(
  'platform:assistant:content',
  async (key, _request, params) => {
    const id = uuidOr404(params.id);
    if (!id) return notFound('Version not found');
    enforceAdminBucket(key);
    return fromConsoleResult(
      await restorePromptVersion(apiAdminCtx(key), { id })
    );
  }
);
