import { beforeEach, describe, expect, it, vi } from 'vitest';

// Rotas do painel que falam com a Meta têm de recusar o papel ANTES da
// chamada: a RLS, quando existe, só barra a gravação local, que vem depois.
// Enviar e reagir pedem `agent`; salvar a configuração pede `admin`.

const ACCOUNT = 'aaaaaaaa-0000-4000-8000-000000000001';

const h = vi.hoisted(() => ({
  role: 'viewer',
  resolveChannel: vi.fn(),
  sendReaction: vi.fn(),
  sendMessage: vi.fn(),
  claim: vi.fn(),
  verifyPhoneNumber: vi.fn(),
  registerPhoneNumber: vi.fn(),
  subscribeWabaToApp: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: (table: string) => {
      const rows: Record<string, unknown> = {
        profiles: { account_id: ACCOUNT, account_role: h.role },
        accounts: { id: ACCOUNT, name: 'Conta' },
        messages: {
          id: 'msg-1',
          message_id: 'wamid.1',
          conversation_id: 'c-1',
        },
        // Atribuída ao próprio chamador: é o caso em que `send` não passa
        // por `claim_conversation` (um Atendente rebaixado a Visualizador).
        conversations: {
          id: 'c-1',
          account_id: ACCOUNT,
          assigned_agent_id: 'user-1',
          contact: { phone: '+5511999990001' },
        },
      };
      const result = () => ({ data: rows[table] ?? null, error: null });
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        upsert: () => b,
        delete: () => b,
        single: async () => result(),
        maybeSingle: async () => result(),
        then: (f: (v: unknown) => unknown) => Promise.resolve(result()).then(f),
      };
      return b;
    },
  }),
}));

// O service_role próprio de `config/route.ts` (número já usado por outra conta).
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => {
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        neq: () => b,
        limit: () => b,
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return b;
    },
  }),
}));

vi.mock('@/lib/notifications/emit', () => ({ emitSystemEvent: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: () => ({ success: true }),
  rateLimitResponse: vi.fn(),
  RATE_LIMITS: { send: {}, react: {} },
}));
vi.mock('@/lib/channels/send', () => ({
  resolveChannelForConversation: h.resolveChannel,
  resolveDefaultChannelId: async () => 'canal-1',
  ChannelNotConfiguredError: class extends Error {},
}));
vi.mock('@/lib/channels/capabilities', () => ({ can: () => true }));
vi.mock('@/lib/channels/registry', () => ({
  getAdapter: () => ({ sendReaction: h.sendReaction }),
}));
vi.mock('@/lib/whatsapp/send-message', () => ({
  sendMessageToConversation: h.sendMessage,
  validateSendMessageParams: vi.fn(),
  SendMessageError: class extends Error {},
}));
vi.mock('@/lib/inbox/assignment', () => ({ claimConversation: h.claim }));
vi.mock('@/lib/ai/tuning/capture', () => ({ captureAfterSend: vi.fn() }));
// `importOriginal`: `billing-graph` estende o `MetaApiError` real.
vi.mock('@/lib/whatsapp/meta-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/whatsapp/meta-api')>()),
  verifyPhoneNumber: h.verifyPhoneNumber,
  registerPhoneNumber: h.registerPhoneNumber,
  subscribeWabaToApp: h.subscribeWabaToApp,
}));
vi.mock('@/lib/whatsapp/cloud-channel-crud', () => ({
  CloudChannelError: class extends Error {},
  resolveSaveTarget: async () => ({ channelId: null, config: null }),
}));

import { POST as saveConfig } from './config/route';
import { POST as react } from './react/route';
import { POST as send } from './send/route';

const post = (path: string, body: unknown) =>
  new Request(`http://x/api/whatsapp/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const callReact = () =>
  react(post('react', { message_id: 'msg-1', emoji: '👍' }));
const callSend = () =>
  send(
    post('send', {
      conversation_id: 'c-1',
      message_type: 'text',
      content_text: 'Olá',
    })
  );
const callSaveConfig = () =>
  saveConfig(
    post('config', {
      phone_number_id: '123',
      waba_id: '456',
      access_token: 'token-do-chamador',
    })
  );

beforeEach(() => {
  h.resolveChannel.mockReset().mockResolvedValue({
    ctx: { channel: { type: 'whatsapp_cloud' } },
  });
  h.sendReaction.mockReset().mockResolvedValue(undefined);
  h.sendMessage.mockReset().mockResolvedValue({});
  h.claim.mockReset().mockResolvedValue({ ok: true });
  h.verifyPhoneNumber.mockReset().mockResolvedValue({});
  h.registerPhoneNumber.mockReset().mockResolvedValue({});
  h.subscribeWabaToApp.mockReset().mockResolvedValue({});
});

describe.each([
  ['POST /react', callReact, h.sendReaction],
  ['POST /send', callSend, h.sendMessage],
])('%s — papel', (_name, call, meta) => {
  it('viewer → 403 sem resolver credencial nem falar com a Meta', async () => {
    h.role = 'viewer';

    const res = await call();

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "This action requires the 'agent' role or higher",
    });
    expect(h.resolveChannel).not.toHaveBeenCalled();
    expect(meta).not.toHaveBeenCalled();
  });

  it.each(['agent', 'admin', 'owner'])('%s → envia', async (role) => {
    h.role = role;

    const res = await call();

    expect(res.status).toBe(200);
    expect(meta).toHaveBeenCalledTimes(1);
  });
});

// O caminho do admin é coberto por `config/route.test.ts`.
describe('POST /config — papel', () => {
  it.each(['viewer', 'agent'])('%s → 403 sem chamar a Meta', async (role) => {
    h.role = role;

    const res = await callSaveConfig();

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "This action requires the 'admin' role or higher",
    });
    expect(h.verifyPhoneNumber).not.toHaveBeenCalled();
    expect(h.registerPhoneNumber).not.toHaveBeenCalled();
    expect(h.subscribeWabaToApp).not.toHaveBeenCalled();
  });
});
