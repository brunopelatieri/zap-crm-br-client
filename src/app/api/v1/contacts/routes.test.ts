import { beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 F2 §8: the guards of the contact routes — the scope each one
// asks for, `dry_run` refused (P-14), the error envelope and
// `Idempotency-Key` on create. The rules themselves are covered by
// src/lib/contacts/service.test.ts.

const requireApiKey = vi.fn();
vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: (...a: unknown[]) => requireApiKey(...a),
}));

const withIdempotency = vi.fn(
  (_k: unknown, _r: unknown, _b: unknown, handler: () => Promise<Response>) =>
    handler()
);
vi.mock('@/lib/api/v1/idempotency', () => ({
  withIdempotency: (...a: Parameters<typeof withIdempotency>) =>
    withIdempotency(...a),
}));

vi.mock('@/lib/service/context', () => ({
  apiServiceCtx: async () => ({ accountId: 'acc', actor: { kind: 'api' } }),
}));

const service = {
  listContacts: vi.fn(),
  createContact: vi.fn(),
  getContact: vi.fn(),
  updateContact: vi.fn(),
  deleteContact: vi.fn(),
  addContactTags: vi.fn(),
  removeContactTag: vi.fn(),
};
vi.mock('@/lib/contacts/service', async (orig) => {
  const real = await orig<typeof import('@/lib/contacts/service')>();
  return {
    ...real,
    listContacts: (...a: unknown[]) => service.listContacts(...a),
    createContact: (...a: unknown[]) => service.createContact(...a),
    getContact: (...a: unknown[]) => service.getContact(...a),
    updateContact: (...a: unknown[]) => service.updateContact(...a),
    deleteContact: (...a: unknown[]) => service.deleteContact(...a),
    addContactTags: (...a: unknown[]) => service.addContactTags(...a),
    removeContactTag: (...a: unknown[]) => service.removeContactTag(...a),
  };
});

import { ApiError } from '@/lib/api/v1/respond';
import { notFound } from '@/lib/service/errors';

import * as list from './route';
import * as one from './[id]/route';
import * as tags from './[id]/tags/route';
import * as tag from './[id]/tags/[tag]/route';

const ID = 'aaaaaaaa-1111-4000-8000-000000000001';
const KEY = {
  supabase: {},
  accountId: 'acc',
  keyId: 'k1',
  keyName: 'Zapier',
  scopes: [],
};
const params = (extra: Record<string, string> = {}) => ({
  params: Promise.resolve({ id: ID, ...extra }),
});
const req = (path: string, method = 'GET', body?: unknown) =>
  new Request(`https://crm.test/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

beforeEach(() => {
  vi.clearAllMocks();
  requireApiKey.mockResolvedValue(KEY);
});

describe('scopes', () => {
  it('each route asks for its scope', async () => {
    service.listContacts.mockResolvedValue({ items: [], nextCursor: null });
    service.deleteContact.mockResolvedValue({ id: ID, deleted: true });
    service.addContactTags.mockResolvedValue({ id: ID });
    service.removeContactTag.mockResolvedValue({ removed: true });
    service.updateContact.mockResolvedValue({ id: ID });

    await list.GET(req('/contacts'));
    await one.DELETE(req(`/contacts/${ID}`, 'DELETE'), params());
    await one.PATCH(req(`/contacts/${ID}`, 'PATCH', { name: 'x' }), params());
    await tags.POST(
      req(`/contacts/${ID}/tags`, 'POST', { tags: ['vip'] }),
      params()
    );
    await tag.DELETE(
      req(`/contacts/${ID}/tags/vip`, 'DELETE'),
      params({ tag: 'vip' })
    );

    expect(requireApiKey.mock.calls.map((c) => c[1])).toEqual([
      'contacts:read',
      'contacts:delete',
      'contacts:write',
      'contacts:write',
      'contacts:write',
    ]);
  });

  it('a key without the scope gets 403 and the service is not called', async () => {
    requireApiKey.mockRejectedValue(
      new ApiError(
        'forbidden',
        "This key lacks the 'contacts:delete' scope",
        403
      )
    );
    const res = await one.DELETE(req(`/contacts/${ID}`, 'DELETE'), params());
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('forbidden');
    expect(service.deleteContact).not.toHaveBeenCalled();
  });
});

describe('dry_run is refused on contacts (P-14)', () => {
  it('?dry_run=true is 400 and nothing runs', async () => {
    const res = await one.DELETE(
      req(`/contacts/${ID}?dry_run=true`, 'DELETE'),
      params()
    );
    expect(res.status).toBe(400);
    expect(service.deleteContact).not.toHaveBeenCalled();

    const created = await list.POST(
      req('/contacts?dry_run=1', 'POST', { phone: '+5511987654321' })
    );
    expect(created.status).toBe(400);
    expect(service.createContact).not.toHaveBeenCalled();
  });

  it('?dry_run=false is accepted', async () => {
    service.deleteContact.mockResolvedValue({ id: ID, deleted: true });
    const res = await one.DELETE(
      req(`/contacts/${ID}?dry_run=false`, 'DELETE'),
      params()
    );
    expect(res.status).toBe(200);
  });
});

describe('envelopes', () => {
  it('a ServiceError keeps its code and status', async () => {
    service.getContact.mockRejectedValue(notFound('Contact'));
    const res = await one.GET(req(`/contacts/${ID}`), params());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'Contact not found' },
    });
  });

  it('PATCH validates the body before calling the service', async () => {
    const res = await one.PATCH(
      req(`/contacts/${ID}`, 'PATCH', { consent: 'yes' }),
      params()
    );
    expect(res.status).toBe(400);
    expect(service.updateContact).not.toHaveBeenCalled();
  });

  it('DELETE of a tag decodes the name from the path once', async () => {
    service.removeContactTag.mockResolvedValue({ removed: true });
    await tag.DELETE(
      req(`/contacts/${ID}/tags/Cliente%20Ouro`, 'DELETE'),
      params({ tag: 'Cliente%20Ouro' })
    );
    expect(service.removeContactTag.mock.calls[0][2]).toBe('Cliente Ouro');
  });
});

describe('POST /contacts', () => {
  it('runs inside withIdempotency and answers 201 when created', async () => {
    service.createContact.mockResolvedValue({
      contact: { id: ID },
      created: true,
    });
    const body = { phone: '+5511987654321', tags: ['vip', 3] };
    const res = await list.POST(req('/contacts', 'POST', body));
    expect(res.status).toBe(201);
    expect(withIdempotency).toHaveBeenCalledTimes(1);
    expect(withIdempotency.mock.calls[0][2]).toEqual(body);
    expect(service.createContact.mock.calls[0][1]).toMatchObject({
      phone: '+5511987654321',
      tags: ['vip'],
    });
  });

  it('a service error inside the idempotent handler is an envelope, not a throw', async () => {
    service.createContact.mockRejectedValue(notFound('Contact'));
    const res = await list.POST(
      req('/contacts', 'POST', { phone: '+5511987654321' })
    );
    expect(res.status).toBe(404);
  });

  it('requires phone', async () => {
    const res = await list.POST(req('/contacts', 'POST', { name: 'x' }));
    expect(res.status).toBe(400);
    expect(withIdempotency).not.toHaveBeenCalled();
  });
});
