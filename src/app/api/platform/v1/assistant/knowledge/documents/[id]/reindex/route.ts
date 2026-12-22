// POST /api/platform/v1/assistant/knowledge/documents/{id}/reindex —
// platform:assistant:content. Volta o documento a `pending` e agenda a
// indexação (a `reindexPlatformDocument` do console).

import {
  enforceAdminBucket,
  fromConsoleResult,
  notFound,
  platformRoute,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import { reindexPlatformDocument } from '@/lib/platform/assistant/admin/knowledge-service';
import { schedulePlatformIndexing } from '@/lib/platform/assistant/admin/route';

export const maxDuration = 300;

export const POST = platformRoute<{ id: string }>(
  'platform:assistant:content',
  async (key, _request, params) => {
    const id = uuidOr404(params.id);
    if (!id) return notFound('Document not found');
    enforceAdminBucket(key);
    const result = await reindexPlatformDocument(apiAdminCtx(key), { id });
    if (result.ok) schedulePlatformIndexing([id]);
    return fromConsoleResult(result);
  }
);
