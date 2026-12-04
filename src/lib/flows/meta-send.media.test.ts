import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 Q-20 — o nó `send_media` do fluxo: o motor roda com
// service_role, que assina qualquer pasta do bucket privado. Um
// `media_url` com o arquivo de OUTRA conta não é assinado nem enviado; o
// motor registra no log (sem o caminho) e falha o passo.

const h = vi.hoisted(() => ({
  sign: vi.fn(async (_db: unknown, url: string) => `${url}?token=signed`),
  send: vi.fn(async () => ({ whatsapp_message_id: 'wamid.1' })),
  db: null as unknown,
}));

vi.mock('./admin-client', () => ({ supabaseAdmin: () => h.db }));
vi.mock('@/lib/storage/sign-media', () => ({
  resolveMediaUrlForServer: h.sign,
}));
vi.mock('@/lib/channels/send', () => ({ sendAndPersistOutbound: h.send }));

import { fakeDb } from '@/lib/ai/tools/test-fake-db';

import { engineSendMedia } from './meta-send';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const USER_A = 'aaaaaaaa-1111-4000-8000-000000000001';
const USER_B = 'bbbbbbbb-1111-4000-8000-000000000002';
const STORAGE = 'https://proj.supabase.co/storage/v1/object/public/flow-media';

function send(link: string) {
  return engineSendMedia({
    accountId: A,
    userId: USER_A,
    conversationId: 'conv-1',
    contactId: 'contact-1',
    kind: 'image',
    link,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  h.db = fakeDb({
    profiles: [
      { user_id: USER_A, account_id: A },
      { user_id: USER_B, account_id: B },
    ],
  }).db;
});

describe('engineSendMedia — media of another account (Q-20)', () => {
  it.each([
    ['another account', `${STORAGE}/account-${B}/x.png`],
    ['a traversal', `${STORAGE}/account-${A}/%252e%252e/account-${B}/x.png`],
    ['a legacy folder of another account member', `${STORAGE}/${USER_B}/x.png`],
    // Q-28: the per-user legacy folder is refused by default.
    ['a legacy folder of this account member', `${STORAGE}/${USER_A}/x.png`],
  ])('%s: not signed, not sent, logged without the path', async (_, link) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(send(link)).rejects.toThrow(/not a file of this account/);
    expect(h.sign).not.toHaveBeenCalled();
    expect(h.send).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain(B);
  });

  it.each([
    ['its own folder', `${STORAGE}/account-${A}/x.png`],
    ['an external URL', 'https://cdn.example.com/x.png'],
  ])('%s: signed (or passed through) and sent', async (_, link) => {
    await send(link);
    expect(h.sign).toHaveBeenCalledOnce();
    expect(h.send).toHaveBeenCalledOnce();
  });

  it('a legacy folder of this account member with MEDIA_ALLOW_LEGACY_USER_FOLDERS=true: sent', async () => {
    vi.stubEnv('MEDIA_ALLOW_LEGACY_USER_FOLDERS', 'true');
    try {
      await send(`${STORAGE}/${USER_A}/x.png`);
      expect(h.sign).toHaveBeenCalledOnce();
      expect(h.send).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
