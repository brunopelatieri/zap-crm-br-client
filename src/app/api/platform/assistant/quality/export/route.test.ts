// O corpo é o arquivo e as contagens vão em cabeçalhos (SPEC 093 §5.11).
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { exportApprovedAnswers, checkRateLimit } = vi.hoisted(() => ({
  exportApprovedAnswers: vi.fn(),
  checkRateLimit: vi.fn(),
}));
vi.mock('@/lib/platform/owner', () => ({
  requirePlatformOwner: async () => ({ email: 'dono@zap.com', userId: 'u1' }),
  parseOwnerEmails: () => [],
}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: () => ({}) }));
vi.mock('@/lib/rate-limit', async (orig) => ({
  ...(await orig<typeof import('@/lib/rate-limit')>()),
  checkRateLimit,
}));
vi.mock('@/lib/platform/assistant/admin/export-service', async (orig) => ({
  ...(await orig<
    typeof import('@/lib/platform/assistant/admin/export-service')
  >()),
  exportApprovedAnswers,
}));

import { GET } from './route';

const get = (query = '') =>
  GET(
    new Request(
      `http://localhost/api/platform/assistant/quality/export${query}`
    )
  );

beforeEach(() => {
  checkRateLimit.mockReturnValue({ success: true });
});

describe('GET /api/platform/assistant/quality/export', () => {
  it('devolve o arquivo e as contagens', async () => {
    exportApprovedAnswers.mockResolvedValue({
      ok: true,
      data: {
        format: 'chat',
        jsonl: '{"a":1}\n',
        lines: 1,
        linesChanged: 1,
        skipped: 2,
        truncated: false,
      },
    });
    const res = await get('?format=chat');
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('{"a":1}\n');
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'application/x-ndjson; charset=utf-8',
      'content-disposition':
        'attachment; filename="assistant-cases-chat.jsonl"',
      'cache-control': 'private, no-store',
      'x-export-lines': '1',
      'x-export-lines-changed': '1',
      'x-export-skipped': '2',
      'x-export-truncated': 'false',
    });
  });

  it('formato inválido = 400 e nada é lido; acima da taxa = 429', async () => {
    expect((await get('?format=csv')).status).toBe(400);
    checkRateLimit.mockReturnValue({
      success: false,
      limit: 30,
      remaining: 0,
      reset: Date.now() + 1000,
    });
    expect((await get()).status).toBe(429);
    expect(exportApprovedAnswers).not.toHaveBeenCalled();
  });
});
