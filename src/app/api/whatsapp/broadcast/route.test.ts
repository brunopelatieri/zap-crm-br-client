import { beforeEach, describe, expect, it, vi } from 'vitest';

// Disparar é enviar mensagem: piso `agent`, como `/api/broadcasts/send`,
// `test-send` e a RLS de `broadcasts`. Esta rota não grava nada, então a
// RLS nunca a barra — a recusa tem de ser da própria rota, ANTES de ler a
// credencial ou chamar a Meta.

const ACCOUNT = 'aaaaaaaa-0000-4000-8000-000000000001';

const h = vi.hoisted(() => ({
  role: 'viewer',
  templateCategory: null as string | null,
  optedOut: [] as { phone: string }[],
  contactsError: null as { message: string } | null,
  contactFilters: [] as [string, unknown][],
  loadAccountQuota: vi.fn(),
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
      if (table === 'contacts') {
        const c: Record<string, unknown> = {
          select: () => c,
          eq: (column: string, value: unknown) => (
            h.contactFilters.push([column, value]),
            c
          ),
          order: () => c,
          range: async () => ({
            data: h.contactsError ? null : h.optedOut,
            error: h.contactsError,
          }),
        };
        return c;
      }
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
  findTemplateRowForWaba: async () =>
    h.templateCategory ? { category: h.templateCategory } : null,
  TemplateChannelMismatchError: class extends Error {},
}));
vi.mock('@/lib/whatsapp/template-row-guard', () => ({
  isMessageTemplate: () => true,
}));
vi.mock('@/lib/whatsapp/messaging-limit-server', () => ({
  loadAccountQuota: h.loadAccountQuota,
}));
vi.mock('@/lib/whatsapp/header-media', () => ({
  createHeaderMediaResolver: () => async (params: unknown) => params,
}));

import { POST } from './route';

const PHONES = ['+5511999990001', '+5511999990002'];

const call = (phones: string[] = PHONES) =>
  POST(
    new Request('http://x/api/whatsapp/broadcast', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        phone_numbers: phones,
        template_name: 'promo',
        template_language: 'pt_BR',
      }),
    })
  );

const quota = (batchLimit: number) => ({
  configured: true,
  snapshot: { batchLimit },
});

beforeEach(() => {
  h.role = 'agent';
  h.templateCategory = null;
  h.optedOut = [];
  h.contactsError = null;
  h.contactFilters = [];
  h.loadAccountQuota.mockReset().mockResolvedValue(quota(250));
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

describe('POST /api/whatsapp/broadcast — descadastro', () => {
  // Gravado sem o nono dígito, como o `wa_id` que a Meta entrega.
  const optedOut = [{ phone: '551199990001' }];

  it.each([null, 'Marketing'])(
    'template %s: não envia a quem pediu para sair',
    async (category) => {
      h.templateCategory = category;
      h.optedOut = optedOut;

      const res = await call();
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(h.sendTemplateMessage).toHaveBeenCalledTimes(1);
      expect(body).toMatchObject({ sent: 1, failed: 1, excludedOptedOut: 1 });
      expect(body.results[0]).toEqual({
        phone: PHONES[0],
        status: 'failed',
        error: 'Contact has opted out of marketing messages',
      });
      expect(h.contactFilters).toEqual([
        ['account_id', ACCOUNT],
        ['opt_in_status', 'opted_out'],
      ]);
    }
  );

  it.each(['Utility', 'Authentication'])(
    'template %s: alcança quem pediu para sair',
    async (category) => {
      h.templateCategory = category;
      h.optedOut = optedOut;

      await call();

      expect(h.sendTemplateMessage).toHaveBeenCalledTimes(2);
    }
  );

  it('sem conseguir ler o descadastro, não envia nada', async () => {
    h.contactsError = { message: 'boom' };

    const res = await call();

    expect(res.status).toBe(500);
    expect(h.sendTemplateMessage).not.toHaveBeenCalled();
  });
});

describe('POST /api/whatsapp/broadcast — teto por disparo', () => {
  it('acima do limite da Meta → 409 sem enviar nada', async () => {
    h.loadAccountQuota.mockResolvedValue(quota(1));

    const res = await call();

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'quota_exceeded' });
    expect(h.sendTemplateMessage).not.toHaveBeenCalled();
    expect(h.loadAccountQuota).toHaveBeenCalledWith(
      expect.anything(),
      ACCOUNT,
      { channelId: 'canal-1' }
    );
  });

  it('descadastrado e número inválido não contam para o limite', async () => {
    h.loadAccountQuota.mockResolvedValue(quota(1));
    h.optedOut = [{ phone: '5511999990001' }];

    const res = await call([...PHONES, 'abc']);

    expect(res.status).toBe(200);
    expect(h.sendTemplateMessage).toHaveBeenCalledTimes(1);
  });
});
