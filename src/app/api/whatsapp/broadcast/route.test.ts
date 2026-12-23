import { beforeEach, describe, expect, it, vi } from 'vitest';

// Disparar é enviar mensagem: piso `agent`, como `/api/broadcasts/send`,
// `test-send` e a RLS de `broadcasts`. Esta rota não grava nada, então a
// RLS nunca a barra — a recusa tem de ser da própria rota, ANTES de ler a
// credencial ou chamar a Meta.

const ACCOUNT = 'aaaaaaaa-0000-4000-8000-000000000001';

const h = vi.hoisted(() => ({
  role: 'viewer',
  resolveCloudConfig: vi.fn(),
  decrypt: vi.fn(),
  sendTemplateMessage: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: (table: string) => {
      const result = () =>
        table === 'profiles'
          ? {
              data: { account_id: ACCOUNT, account_role: h.role },
              error: null,
            }
          : { data: { id: ACCOUNT, name: 'Conta' }, error: null };
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => result(),
      };
      return b;
    },
  }),
}));

vi.mock('@/lib/notifications/emit', () => ({ emitSystemEvent: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ success: true }),
  rateLimitResponse: vi.fn(),
  RATE_LIMITS: { broadcast: {} },
}));
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: h.decrypt }));
vi.mock('@/lib/whatsapp/cloud-channels', () => ({
  resolveCloudConfig: h.resolveCloudConfig,
}));
vi.mock('@/lib/whatsapp/meta-api', () => ({
  sendTemplateMessage: h.sendTemplateMessage,
}));
vi.mock('@/lib/whatsapp/billing-signal', () => ({
  schedulePaymentErrorSignal: vi.fn(),
}));
vi.mock('@/lib/whatsapp/template-waba', () => ({
  assertTemplateChannelCompatible: vi.fn(),
  findTemplateRowForWaba: async () => null,
  TemplateChannelMismatchError: class extends Error {},
}));
vi.mock('@/lib/whatsapp/header-media', () => ({
  createHeaderMediaResolver: () => async (params: unknown) => params,
}));

import { POST } from './route';

const call = () =>
  POST(
    new Request('http://x/api/whatsapp/broadcast', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        phone_numbers: ['+5511999990001', '+5511999990002'],
        template_name: 'promo',
        template_language: 'pt_BR',
      }),
    })
  );

beforeEach(() => {
  h.resolveCloudConfig.mockReset().mockResolvedValue({
    channel: { id: 'canal-1' },
    config: {
      waba_id: 'waba-1',
      phone_number_id: 'numero-1',
      access_token: 'cifrado',
    },
  });
  h.decrypt.mockReset().mockReturnValue('token');
  h.sendTemplateMessage.mockReset().mockResolvedValue({ messageId: 'wamid.1' });
});

describe('POST /api/whatsapp/broadcast — papel', () => {
  it('viewer → 403 sem ler credencial nem chamar a Meta', async () => {
    h.role = 'viewer';

    const res = await call();

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "This action requires the 'agent' role or higher",
    });
    expect(h.resolveCloudConfig).not.toHaveBeenCalled();
    expect(h.decrypt).not.toHaveBeenCalled();
    expect(h.sendTemplateMessage).not.toHaveBeenCalled();
  });

  it.each(['agent', 'admin', 'owner'])('%s → envia', async (role) => {
    h.role = role;

    const res = await call();

    expect(res.status).toBe(200);
    expect(h.sendTemplateMessage).toHaveBeenCalledTimes(2);
  });
});
