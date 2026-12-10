import { describe, expect, it, vi } from 'vitest';

// Separação de escopo (SPEC 091 §6): os dois sentidos.
//   - chave de PLATAFORMA em `/api/v1` → 401, sem nem consultar `api_keys`;
//   - chave de CONTA em `/api/platform/v1` → 404 (coberto também em
//     `api-keys.test.ts`, aqui repetido junto para ler os dois lados lado a lado).

const findActiveKeyByHash = vi.fn();
vi.mock('@/lib/api-keys/store', () => ({
  findActiveKeyByHash: (...args: unknown[]) => findActiveKeyByHash(...args),
  touchLastUsed: vi.fn(),
}));
vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: () => ({}) }));

const platformDbFrom = vi.fn();
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => ({ from: platformDbFrom }),
}));

import { ApiError } from '@/lib/api/v1/respond';
import { requireApiKey } from '@/lib/auth/api-context';

import { generatePlatformKey, requirePlatformApiKey } from './api-keys';

async function statusOf(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (err) {
    if (err instanceof ApiError) return err.status;
    throw err;
  }
}

describe('separação entre chave de conta e chave de plataforma', () => {
  it('chave de plataforma em /api/v1 → 401, api_keys nunca consultada', async () => {
    const { plaintext } = generatePlatformKey();
    const request = new Request('http://localhost/api/v1/me', {
      headers: { authorization: `Bearer ${plaintext}` },
    });
    expect(await statusOf(requireApiKey(request))).toBe(401);
    expect(findActiveKeyByHash).not.toHaveBeenCalled();
  });

  it('chave de conta em /api/platform/v1 → 404, platform_api_keys nunca consultada', async () => {
    vi.stubEnv('PLATFORM_OWNER_EMAILS', 'bruno@zapcrmbr.com');
    const request = new Request('http://localhost/api/platform/v1/summary', {
      headers: { authorization: `Bearer wacrm_live_${'A'.repeat(43)}` },
    });
    expect(
      await statusOf(requirePlatformApiKey(request, 'platform:read'))
    ).toBe(404);
    expect(platformDbFrom).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
