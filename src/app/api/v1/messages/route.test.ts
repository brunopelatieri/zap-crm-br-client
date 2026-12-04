import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// SPEC 090 Q-27 — `POST /api/v1/messages` honra `Idempotency-Key`: a
// repetição com a mesma chave (o MCP repete depois de tempo esgotado ou
// 502/504) devolve a resposta guardada e NÃO envia de novo. O
// `withIdempotency` daqui é um dublê em memória com a mesma regra de
// guarda (2xx e 5xx que não 503 ficam; 4xx e 503 liberam): o real é
// testado em `src/lib/api/v1/idempotency.test.ts`.
// ---------------------------------------------------------------------------

const ctx = {
  supabase: {},
  accountId: 'acct-1',
  keyId: 'key-1',
  keyName: 'Integração',
  scopes: ['messages:send'],
};

vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: vi.fn(async () => ctx),
}));

const stored = new Map<string, { status: number; body: unknown }>();
vi.mock('@/lib/api/v1/idempotency', () => ({
  withIdempotency: async (
    _ctx: unknown,
    request: Request,
    _body: unknown,
    handler: () => Promise<Response>
  ) => {
    const key = request.headers.get('Idempotency-Key');
    if (key && stored.has(key)) {
      const hit = stored.get(key)!;
      return Response.json(hit.body, { status: hit.status });
    }
    const res = await handler();
    const keep = res.status < 400 || (res.status >= 500 && res.status !== 503);
    if (key && keep) {
      stored.set(key, { status: res.status, body: await res.clone().json() });
    }
    return res;
  },
}));

const resolveConversationByPhone = vi.fn();
vi.mock('@/lib/whatsapp/resolve-conversation', () => ({
  resolveConversationByPhone: (...a: unknown[]) =>
    resolveConversationByPhone(...a),
}));

const sendMessageToConversation = vi.fn();
vi.mock('@/lib/whatsapp/send-message', async (orig) => ({
  ...(await orig<typeof import('@/lib/whatsapp/send-message')>()),
  sendMessageToConversation: (...a: unknown[]) =>
    sendMessageToConversation(...a),
}));

import { POST } from './route';

function req(body: unknown, key?: string): Request {
  return new Request('http://x/api/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  stored.clear();
  resolveConversationByPhone.mockReset().mockResolvedValue({
    conversationId: 'conv-1',
    contactId: 'contact-1',
    contactCreated: false,
  });
  sendMessageToConversation.mockReset().mockResolvedValue({
    messageId: 'msg-1',
    whatsappMessageId: 'wamid-1',
  });
});

describe('POST /api/v1/messages — Idempotency-Key (Q-27)', () => {
  const body = { to: '+5511999990000', text: 'Olá' };

  it('mesma chave duas vezes: envia uma vez só e devolve a mesma resposta', async () => {
    const first = await POST(req(body, 'k-1'));
    const second = await POST(req(body, 'k-1'));
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual(await first.json());
    expect(sendMessageToConversation).toHaveBeenCalledTimes(1);
  });

  it('sem chave: cada chamada envia', async () => {
    await POST(req(body));
    await POST(req(body));
    expect(sendMessageToConversation).toHaveBeenCalledTimes(2);
  });

  it('?dry_run=true é recusado (400) e nada é enviado', async () => {
    const res = await POST(
      new Request('http://x/api/v1/messages?dry_run=true', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    );
    expect(res.status).toBe(400);
    expect(sendMessageToConversation).not.toHaveBeenCalled();
  });

  it('erro de validação (400) não envia e libera a chave', async () => {
    const bad = await POST(req({ text: 'sem destino' }, 'k-2'));
    expect(bad.status).toBe(400);
    expect(sendMessageToConversation).not.toHaveBeenCalled();
    const ok = await POST(req(body, 'k-2'));
    expect(ok.status).toBe(201);
    expect(sendMessageToConversation).toHaveBeenCalledTimes(1);
  });
});
