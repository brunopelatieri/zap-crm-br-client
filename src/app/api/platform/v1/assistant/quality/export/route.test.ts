// Escopo de leitura antes de tudo, envelope da v1 e ator da chave
// (SPEC 093 §5.9, §5.11).
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api/v1/respond';

const { requirePlatformApiKey, exportApprovedAnswers } = vi.hoisted(() => ({
  requirePlatformApiKey: vi.fn(),
  exportApprovedAnswers: vi.fn(),
}));
vi.mock('@/lib/platform/api-keys', () => ({ requirePlatformApiKey }));
vi.mock('@/lib/platform/assistant/admin/export-service', async (orig) => ({
  ...(await orig<
    typeof import('@/lib/platform/assistant/admin/export-service')
  >()),
  exportApprovedAnswers,
}));

import { GET } from './route';

const get = (query = '') =>
  GET(new Request(`http://localhost/api/platform/v1/x${query}`), {
    params: Promise.resolve({}),
  });
const key = (keyId: string) => ({
  db: {},
  keyId,
  actor: 'api:zapcrm_platform_Ab',
  scopes: ['platform:assistant:read'],
});

describe('GET /api/platform/v1/assistant/quality/export', () => {
  it('pede platform:assistant:read e devolve o arquivo no envelope', async () => {
    requirePlatformApiKey.mockResolvedValue(key('k-1'));
    exportApprovedAnswers.mockResolvedValue({
      ok: true,
      data: {
        format: 'eval',
        jsonl: '{}\n',
        lines: 1,
        linesChanged: 0,
        skipped: 0,
        truncated: false,
      },
    });
    const res = await get();
    expect(requirePlatformApiKey.mock.calls[0][1]).toBe(
      'platform:assistant:read'
    );
    expect(exportApprovedAnswers).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: 'api:zapcrm_platform_Ab',
        keyId: 'k-1',
        userId: null,
      }),
      { format: 'eval' }
    );
    expect(await res.json()).toEqual({
      data: {
        format: 'eval',
        lines: 1,
        lines_changed: 0,
        skipped: 0,
        truncated: false,
        jsonl: '{}\n',
      },
    });
  });

  it('chave recusada não chega ao serviço; formato inválido = 400', async () => {
    requirePlatformApiKey.mockRejectedValueOnce(
      new ApiError('not_found', 'Not found', 404)
    );
    expect((await get()).status).toBe(404);
    requirePlatformApiKey.mockResolvedValue(key('k-1'));
    expect((await get('?format=x')).status).toBe(400);
    expect(exportApprovedAnswers).not.toHaveBeenCalled();
  });

  it('passa pelo balde por chave (30/min)', async () => {
    requirePlatformApiKey.mockResolvedValue(key('k-balde'));
    exportApprovedAnswers.mockResolvedValue({
      ok: false,
      status: 500,
      code: 'internal_error',
      error: 'x',
    });
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await get()).status;
    expect(last).toBe(429);
  });
});
