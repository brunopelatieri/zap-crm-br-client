import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 Q-20 — `POST /api/v1/broadcasts` imediato (`createBroadcast`).
// Este caminho não aceita mídia no corpo: o header vem da linha do
// template, e o fan-out o assina com o service_role da chave de API. Um
// template cujo header aponta para a pasta de OUTRA conta é recusado com
// 400 antes de criar contato, linha ou destinatário.

const h = vi.hoisted(() => ({
  template: null as Record<string, unknown> | null,
  findOrCreateContact: vi.fn(async () => ({ id: 'contact-1' })),
}));

vi.mock('@/lib/platform/blocked', () => ({
  isAccountBlocked: async () => false,
}));
vi.mock('@/lib/channels/account-channel-types', () => ({
  loadAccountChannelTypes: async () => ['whatsapp_cloud'],
}));
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: () => 'token' }));
vi.mock('@/lib/whatsapp/cloud-channels', () => ({
  resolveCloudConfig: async () => ({
    channel: { id: 'ch-1' },
    config: { waba_id: 'waba-1', phone_number_id: 'pn-1', access_token: 'x' },
  }),
}));
vi.mock('@/lib/whatsapp/template-waba', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp/template-waba')>()),
  assertTemplateChannelCompatible: async () => {},
  findTemplateRowForWaba: async () => h.template,
}));
vi.mock('@/lib/api/v1/contacts', () => ({
  findOrCreateContact: h.findOrCreateContact,
}));

import { fakeDb } from '@/lib/ai/tools/test-fake-db';

import { createBroadcast } from './broadcast-core';

const ACCOUNT = 'aaaaaaaa-0000-4000-8000-000000000001';
const STORAGE = 'https://proj.supabase.co/storage/v1/object/public/chat-media';

function template(headerUrl: string) {
  return {
    id: 't-1',
    account_id: ACCOUNT,
    user_id: 'u-1',
    name: 'promo',
    language: 'pt_BR',
    header_type: 'image',
    header_media_url: headerUrl,
    body_text: 'Oi',
  };
}

function run() {
  const fake = fakeDb({ broadcasts: [], broadcast_recipients: [] });
  return {
    fake,
    promise: createBroadcast(fake.db, ACCOUNT, 'u-1', {
      templateName: 'promo',
      templateLanguage: 'pt_BR',
      recipients: [{ to: '+5511999990001' }],
    }),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createBroadcast — header media of the template (Q-20)', () => {
  it.each([
    [
      'another account',
      `${STORAGE}/account-bbbbbbbb-0000-4000-8000-000000000002/x.png`,
    ],
    ['a traversal', `${STORAGE}/account-${ACCOUNT}/%252e%252e/account-b/x.png`],
  ])(
    'header of %s → 400 invalid_reference, nothing created',
    async (_, url) => {
      h.template = template(url);
      const { fake, promise } = run();
      await expect(promise).rejects.toMatchObject({
        code: 'invalid_reference',
        status: 400,
      });
      expect(h.findOrCreateContact).not.toHaveBeenCalled();
      expect(fake.writes).toEqual([]);
    }
  );

  it.each([
    ['its own folder', `${STORAGE}/account-${ACCOUNT}/x.png`],
    ['an external URL', 'https://cdn.example.com/banner.png'],
  ])('header in %s is accepted', async (_, url) => {
    h.template = template(url);
    const { promise } = run();
    const plan = await promise;
    expect(plan.templateRow?.header_media_url).toBe(url);
    expect(h.findOrCreateContact).toHaveBeenCalledOnce();
  });
});

describe('createBroadcast — posição dos params', () => {
  it('não-texto vira vazio no lugar, sem deslocar os seguintes', async () => {
    h.template = null;
    const fake = fakeDb({ broadcasts: [], broadcast_recipients: [] });
    const plan = await createBroadcast(fake.db, ACCOUNT, 'u-1', {
      templateName: 'promo',
      templateLanguage: 'pt_BR',
      recipients: [
        {
          to: '+5511999990001',
          params: [null, 'pedido 12'] as unknown as string[],
        },
      ],
    });
    expect(plan.planned[0].params).toEqual(['', 'pedido 12']);
  });
});
