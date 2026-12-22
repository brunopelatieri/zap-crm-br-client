// ============================================================
// GET    /api/platform/v1/assistant/knowledge/documents/{id} — assistant:read
// PATCH  /api/platform/v1/assistant/knowledge/documents/{id} — assistant:content
// DELETE /api/platform/v1/assistant/knowledge/documents/{id} — assistant:content
// (SPEC 091 A-7, A-19, §5.5)
//
//   DELETE apaga SÓ o documento da base do assistente (trechos em cascata).
//   É o ÚNICO `DELETE` de `/api/platform/v1`: conta, usuário e membro nunca
//   têm (A-19; `a19.test.ts` varre as rotas e só abre esta exceção).
// ============================================================

import {
  enforceAdminBucket,
  fromConsoleResult,
  notFound,
  platformRoute,
  readJson,
  uuidOr404,
} from '@/lib/platform/api-v1';
import { apiAdminCtx } from '@/lib/platform/assistant/admin/context';
import {
  deletePlatformDocument,
  getPlatformDocument,
  parsePlatformKbPatch,
  updatePlatformDocument,
} from '@/lib/platform/assistant/admin/knowledge-service';
import { schedulePlatformIndexing } from '@/lib/platform/assistant/admin/route';

export const maxDuration = 300;

type Params = { id: string };

export const GET = platformRoute<Params>(
  'platform:assistant:read',
  async (key, _request, params) => {
    const id = uuidOr404(params.id);
    if (!id) return notFound('Document not found');
    return fromConsoleResult(
      await getPlatformDocument(apiAdminCtx(key), { id })
    );
  }
);

export const PATCH = platformRoute<Params>(
  'platform:assistant:content',
  async (key, request, params) => {
    const id = uuidOr404(params.id);
    if (!id) return notFound('Document not found');
    enforceAdminBucket(key);
    const patch = parsePlatformKbPatch(await readJson(request));
    if (!patch.ok) return fromConsoleResult(patch);
    const result = await updatePlatformDocument(apiAdminCtx(key), {
      id,
      patch: patch.data,
    });
    if (result.ok && result.data.reindex) schedulePlatformIndexing([id]);
    return fromConsoleResult(result);
  }
);

export const DELETE = platformRoute<Params>(
  'platform:assistant:content',
  async (key, _request, params) => {
    const id = uuidOr404(params.id);
    if (!id) return notFound('Document not found');
    enforceAdminBucket(key);
    return fromConsoleResult(
      await deletePlatformDocument(apiAdminCtx(key), { id })
    );
  }
);
