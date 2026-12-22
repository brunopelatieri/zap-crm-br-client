import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// SPEC 092 D-13 — as quatro rotas que carregam a configuração repassam o
// `AiError` do `loadAiConfig` como veio (chave ilegível = 400
// `key_decrypt_failed`, erro de banco = 500 `database_error`); qualquer outro
// erro vira `database_error` 500. Antes, TODO erro virava "chave ilegível".
// As rotas são as reais; `loadAiConfig` é o dublê que falha.
// ---------------------------------------------------------------------------

const h = vi.hoisted(() => ({ loadAiConfig: vi.fn() }));

vi.mock('@/lib/ai/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai/config')>()),
  loadAiConfig: h.loadAiConfig,
}));

vi.mock('@/lib/auth/account', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth/account')>();
  const conversations = {
    select: () => ({
      eq: () => ({
        maybeSingle: () => Promise.resolve({ data: { id: 'c1' }, error: null }),
      }),
    }),
  };
  const ctx = () => ({
    supabase: { from: () => conversations },
    userId: 'user-1',
    accountId: 'acct-1',
    role: 'admin',
  });
  return {
    ...actual,
    requireRole: vi.fn(async () => ctx()),
    getCurrentAccount: vi.fn(async () => ctx()),
  };
});
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: () => ({}) }));
vi.mock('@/lib/ai/plan-gate', () => ({
  requireAiFeature: vi.fn(async () => {}),
  hasAiFeature: vi.fn(async () => true),
}));
vi.mock('@/lib/rate-limit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/rate-limit')>()),
  checkRateLimit: () => ({ success: true }),
}));

import { AiError } from '@/lib/ai/types';
import { POST as draft } from './draft/route';
import { POST as playground } from './playground/route';
import { POST as evalRuns } from './eval/runs/route';
import { POST as toolsTest } from './tools/test/route';

const json = (body: unknown) =>
  new Request('http://test/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const ROUTES: [string, () => Promise<Response>][] = [
  ['draft', () => draft(json({ conversation_id: 'c1' }))],
  [
    'playground',
    () => playground(json({ messages: [{ role: 'user', content: 'oi' }] })),
  ],
  ['eval/runs', () => evalRuns(json({ confirm: true }))],
  ['tools/test', () => toolsTest()],
];

beforeEach(() => {
  h.loadAiConfig.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe.each(ROUTES)(
  'POST /api/ai/%s — loading the configuration',
  (_n, call) => {
    it('a database error is 500 database_error', async () => {
      h.loadAiConfig.mockRejectedValue(
        new AiError('Could not load the AI configuration.', {
          code: 'database_error',
          status: 500,
        })
      );
      const res = await call();
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: 'Could not load the AI configuration.',
        code: 'database_error',
      });
    });

    it('an unreadable key is 400 key_decrypt_failed', async () => {
      h.loadAiConfig.mockRejectedValue(
        new AiError('Stored API key could not be decrypted.', {
          code: 'key_decrypt_failed',
          status: 400,
        })
      );
      const res = await call();
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: 'Stored API key could not be decrypted.',
        code: 'key_decrypt_failed',
      });
    });

    it('any other error is 500 database_error, not "unreadable key", and never echoes its message', async () => {
      h.loadAiConfig.mockRejectedValue(
        Object.assign(new Error('relation "ai_configs" secret detail'), {
          code: '42P01',
        })
      );
      const res = await call();
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({
        error: 'Could not load the AI configuration.',
        code: 'database_error',
      });
      expect(JSON.stringify(body)).not.toContain('secret detail');
    });
  }
);
