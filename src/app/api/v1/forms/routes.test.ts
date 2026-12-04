import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 F4 §8: the guards of the v1 form routes — the scope each one
// asks for, the config-write budget on writes, the STRICT `forms_enabled`
// plan item, `dry_run`, `Idempotency-Key` on the creating POSTs, the
// serializers and the public origin of links. The rules themselves are
// covered by src/lib/forms/service.test.ts.

const requireApiKey = vi.fn();
vi.mock('@/lib/auth/api-context', () => ({
  requireApiKey: (...a: unknown[]) => requireApiKey(...a),
}));

const requirePlanFeature = vi.fn();
vi.mock('@/lib/api/v1/plan-feature', () => ({
  requirePlanFeature: (...a: unknown[]) => requirePlanFeature(...a),
}));

const requireConfigWriteBudget = vi.fn();
vi.mock('@/lib/api/v1/config-write-limit', () => ({
  requireConfigWriteBudget: (...a: unknown[]) => requireConfigWriteBudget(...a),
}));

const withIdempotency = vi.fn(
  (_k: unknown, _r: unknown, _b: unknown, handler: () => Promise<Response>) =>
    handler()
);
vi.mock('@/lib/api/v1/idempotency', () => ({
  withIdempotency: (...a: Parameters<typeof withIdempotency>) =>
    withIdempotency(...a),
}));

const apiServiceCtx = vi.fn(
  async (_key: unknown, opts: { dryRun?: boolean } = {}) => ({
    accountId: 'acc',
    actor: { kind: 'api' },
    dryRun: opts.dryRun ?? false,
  })
);
vi.mock('@/lib/service/context', () => ({
  apiServiceCtx: (...a: Parameters<typeof apiServiceCtx>) =>
    apiServiceCtx(...a),
}));

const service = vi.hoisted(() => ({
  listForms: vi.fn(),
  createForm: vi.fn(),
  getForm: vi.fn(),
  updateForm: vi.fn(),
  deleteForm: vi.fn(),
  replaceFormFields: vi.fn(),
  transitionForm: vi.fn(),
  duplicateForm: vi.fn(),
  listFormResponses: vi.fn(),
  getFormResponse: vi.fn(),
  deleteFormResponses: vi.fn(),
  createFormLink: vi.fn(),
}));
vi.mock('@/lib/forms/service', async (orig) => {
  const real = await orig<typeof import('@/lib/forms/service')>();
  const wrapped = Object.fromEntries(
    Object.entries(service).map(([name, fn]) => [
      name,
      (...a: unknown[]) => fn(...a),
    ])
  );
  return { ...real, ...wrapped };
});

import { ApiError } from '@/lib/api/v1/respond';
import { FormsValidationError } from '@/lib/forms/service';
import { invalidState, notFound } from '@/lib/service/errors';

import * as list from './route';
import * as schema from './schema/route';
import * as one from './[id]/route';
import * as fields from './[id]/fields/route';
import * as publish from './[id]/publish/route';
import * as unpublish from './[id]/unpublish/route';
import * as archive from './[id]/archive/route';
import * as restore from './[id]/restore/route';
import * as duplicate from './[id]/duplicate/route';
import * as responses from './[id]/responses/route';
import * as response from './[id]/responses/[rid]/route';
import * as responsesDelete from './[id]/responses/delete/route';
import * as links from './[id]/links/route';

const ID = 'aaaaaaaa-1111-4000-8000-000000000001';
const RID = 'bbbbbbbb-2222-4000-8000-000000000002';
const KEY = {
  supabase: { tag: 'service-role' },
  accountId: 'acc',
  keyId: 'k1',
  keyName: 'Zapier',
  scopes: [],
};
const FORM = {
  id: ID,
  account_id: 'acc',
  user_id: 'owner',
  name: 'Lead',
  slug: 'lead',
  status: 'draft',
  created_at: '2026-12-01T00:00:00.000Z',
};
const FIELD = { id: 'f1', account_id: 'acc', form_id: ID, type: 'phone' };

const params = (extra: Record<string, string> = {}) => ({
  params: Promise.resolve({ id: ID, rid: RID, ...extra }),
});
const req = (
  path: string,
  method = 'GET',
  body?: unknown,
  headers: Record<string, string> = {}
) =>
  new Request(`https://crm.test/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  });
const written = <T>(value: T) => ({ dryRun: false as const, value });

beforeEach(() => {
  vi.clearAllMocks();
  requireApiKey.mockResolvedValue(KEY);
  requirePlanFeature.mockResolvedValue(undefined);
  requireConfigWriteBudget.mockReset();
  service.listForms.mockResolvedValue({ items: [], hasMore: false });
  service.createForm.mockResolvedValue(
    written({ form: FORM, fields: [FIELD] })
  );
  service.getForm.mockResolvedValue({ form: FORM, fields: [FIELD] });
  service.updateForm.mockResolvedValue(written(FORM));
  service.deleteForm.mockResolvedValue({ form: FORM });
  service.replaceFormFields.mockResolvedValue(
    written({ fields: [FIELD], version: 2 })
  );
  service.transitionForm.mockResolvedValue(written(FORM));
  service.duplicateForm.mockResolvedValue(
    written({ form: FORM, fields: [FIELD] })
  );
  service.listFormResponses.mockResolvedValue({ items: [], hasMore: false });
  service.getFormResponse.mockResolvedValue({
    response: { id: RID, contacts: { id: 'c1', name: 'Ana', phone: '+55' } },
    files: [],
  });
  service.deleteFormResponses.mockResolvedValue({
    deleted: 2,
    filesRemoved: 1,
  });
  service.createFormLink.mockResolvedValue({
    url: 'https://crm.example/f/lead',
    expires_at: null,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Every handler, with what it must ask for. */
const ROUTES: {
  name: string;
  call: () => Promise<Response>;
  scope: string;
  config: boolean;
}[] = [
  {
    name: 'GET /forms',
    call: () => list.GET(req('/forms')),
    scope: 'forms:read',
    config: false,
  },
  {
    name: 'POST /forms',
    call: () => list.POST(req('/forms', 'POST', { name: 'x' })),
    scope: 'forms:write',
    config: true,
  },
  {
    name: 'GET /forms/schema',
    call: () => schema.GET(req('/forms/schema')),
    scope: 'forms:read',
    config: false,
  },
  {
    name: 'GET /forms/{id}',
    call: () => one.GET(req(`/forms/${ID}`), params()),
    scope: 'forms:read',
    config: false,
  },
  {
    name: 'PUT /forms/{id}',
    call: () => one.PUT(req(`/forms/${ID}`, 'PUT', { name: 'y' }), params()),
    scope: 'forms:write',
    config: true,
  },
  {
    name: 'DELETE /forms/{id}',
    call: () => one.DELETE(req(`/forms/${ID}`, 'DELETE'), params()),
    scope: 'forms:delete',
    config: true,
  },
  {
    name: 'PUT /forms/{id}/fields',
    call: () =>
      fields.PUT(req(`/forms/${ID}/fields`, 'PUT', { fields: [] }), params()),
    scope: 'forms:write',
    config: true,
  },
  ...(
    [
      ['publish', publish],
      ['unpublish', unpublish],
      ['archive', archive],
      ['restore', restore],
    ] as const
  ).map(([name, mod]) => ({
    name: `POST /forms/{id}/${name}`,
    call: () => mod.POST(req(`/forms/${ID}/${name}`, 'POST'), params()),
    scope: 'forms:write',
    config: true,
  })),
  {
    name: 'POST /forms/{id}/duplicate',
    call: () =>
      duplicate.POST(req(`/forms/${ID}/duplicate`, 'POST', {}), params()),
    scope: 'forms:write',
    config: true,
  },
  {
    name: 'GET /forms/{id}/responses',
    call: () => responses.GET(req(`/forms/${ID}/responses`), params()),
    scope: 'forms:read',
    config: false,
  },
  {
    name: 'GET /forms/{id}/responses/{rid}',
    call: () =>
      response.GET(req(`/forms/${ID}/responses/${RID}`), params({ rid: RID })),
    scope: 'forms:read',
    config: false,
  },
  {
    name: 'POST /forms/{id}/responses/delete',
    call: () =>
      responsesDelete.POST(
        req(`/forms/${ID}/responses/delete`, 'POST', { all: true }),
        params()
      ),
    scope: 'forms:delete',
    config: true,
  },
  {
    name: 'POST /forms/{id}/links',
    call: () =>
      links.POST(
        req(`/forms/${ID}/links`, 'POST', { contact_id: 'c1' }),
        params()
      ),
    scope: 'forms:write',
    config: false,
  },
];

describe('guards', () => {
  it.each(ROUTES)(
    '$name asks for $scope and the forms_enabled item',
    async (r) => {
      const res = await r.call();
      expect(res.status).toBeLessThan(300);
      expect(requireApiKey).toHaveBeenCalledTimes(1);
      expect(requireApiKey.mock.calls[0][1]).toBe(r.scope);
      expect(requirePlanFeature).toHaveBeenCalledWith(KEY, 'forms_enabled');
      expect(requireConfigWriteBudget).toHaveBeenCalledTimes(r.config ? 1 : 0);
    }
  );

  it('a key without the scope gets 403 and nothing else runs', async () => {
    requireApiKey.mockRejectedValue(
      new ApiError('forbidden', "This key lacks the 'forms:delete' scope", 403)
    );
    const res = await one.DELETE(req(`/forms/${ID}`, 'DELETE'), params());
    expect(res.status).toBe(403);
    expect(requirePlanFeature).not.toHaveBeenCalled();
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
    expect(service.deleteForm).not.toHaveBeenCalled();
  });

  it('forms_enabled out of the plan is 403 feature_not_in_plan, service untouched', async () => {
    requirePlanFeature.mockRejectedValue(
      new ApiError('feature_not_in_plan', 'Not in plan', 403)
    );
    const res = await list.POST(req('/forms', 'POST', {}));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('feature_not_in_plan');
    expect(service.createForm).not.toHaveBeenCalled();
    expect(withIdempotency).not.toHaveBeenCalled();
  });

  it('Q-19: a refusal by the plan does not spend the config budget', async () => {
    requirePlanFeature.mockRejectedValue(
      new ApiError('feature_not_in_plan', 'Not in plan', 403)
    );
    const res = await list.POST(req('/forms', 'POST', {}));
    expect(res.status).toBe(403);
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
  });

  it('a spent config budget is 429 and the service is not called', async () => {
    requireConfigWriteBudget.mockImplementation(() => {
      throw new ApiError('rate_limited', 'Too many requests', 429);
    });
    const res = await fields.PUT(
      req(`/forms/${ID}/fields`, 'PUT', { fields: [] }),
      params()
    );
    expect(res.status).toBe(429);
    expect(service.replaceFormFields).not.toHaveBeenCalled();
  });
});

describe('dry_run', () => {
  it('reaches the service context and answers the dry-run envelope', async () => {
    service.updateForm.mockResolvedValue({
      dryRun: true,
      wouldWrite: { name: 'y' },
    });
    const res = await one.PUT(
      req(`/forms/${ID}?dry_run=true`, 'PUT', { name: 'y' }),
      params()
    );
    expect(res.status).toBe(200);
    expect(apiServiceCtx.mock.calls[0][1]).toEqual({ dryRun: true });
    expect((await res.json()).data).toMatchObject({
      dry_run: true,
      valid: true,
      would_write: { name: 'y' },
    });
  });

  it('a validation error in dry run is valid:false, not an error', async () => {
    service.transitionForm.mockRejectedValue(
      new FormsValidationError([{ code: 'identity_required' }])
    );
    const res = await publish.POST(
      req(`/forms/${ID}/publish?dry_run=1`, 'POST'),
      params()
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toMatchObject({
      dry_run: true,
      valid: false,
    });
  });

  it('an invalid dry_run value is 400 before the service', async () => {
    const res = await list.POST(req('/forms?dry_run=maybe', 'POST', {}));
    expect(res.status).toBe(400);
    expect(service.createForm).not.toHaveBeenCalled();
  });
});

describe('dry_run is refused where there is no simulation', () => {
  it('DELETE, responses/delete and links answer 400 and run nothing', async () => {
    const del = await one.DELETE(
      req(`/forms/${ID}?dry_run=true`, 'DELETE'),
      params()
    );
    const erase = await responsesDelete.POST(
      req(`/forms/${ID}/responses/delete?dry_run=1`, 'POST', { all: true }),
      params()
    );
    const link = await links.POST(
      req(`/forms/${ID}/links?dry_run=true`, 'POST', {}),
      params()
    );
    expect([del.status, erase.status, link.status]).toEqual([400, 400, 400]);
    expect(service.deleteForm).not.toHaveBeenCalled();
    expect(service.deleteFormResponses).not.toHaveBeenCalled();
    expect(service.createFormLink).not.toHaveBeenCalled();
  });

  it('?dry_run=false still deletes', async () => {
    const res = await one.DELETE(
      req(`/forms/${ID}?dry_run=false`, 'DELETE'),
      params()
    );
    expect(res.status).toBe(200);
    expect(service.deleteForm).toHaveBeenCalledTimes(1);
  });
});

describe('POST /forms and duplicate', () => {
  it('an empty body creates a blank draft (the body is optional)', async () => {
    const res = await list.POST(req('/forms', 'POST'));
    expect(res.status).toBe(201);
    expect(service.createForm.mock.calls[0][1]).toEqual({ body: {} });
  });

  it('create runs inside withIdempotency, answers 201 and hides account_id/user_id', async () => {
    const body = { template: 'lead', name: 'Lead' };
    const res = await list.POST(req('/forms', 'POST', body));
    expect(res.status).toBe(201);
    expect(withIdempotency).toHaveBeenCalledTimes(1);
    expect(withIdempotency.mock.calls[0][2]).toEqual(body);
    expect(service.createForm.mock.calls[0][1]).toEqual({ body });
    const json = await res.json();
    expect(json.data).toMatchObject({ id: ID, status: 'draft' });
    expect(json.data).not.toHaveProperty('account_id');
    expect(json.data).not.toHaveProperty('user_id');
    expect(json.data.fields[0]).not.toHaveProperty('account_id');
    expect(json.data.fields[0]).not.toHaveProperty('form_id');
  });

  it('duplicate is idempotent and 201', async () => {
    const res = await duplicate.POST(
      req(`/forms/${ID}/duplicate`, 'POST', { name: 'Copy' }),
      params()
    );
    expect(res.status).toBe(201);
    expect(withIdempotency).toHaveBeenCalledTimes(1);
    expect(service.duplicateForm.mock.calls[0][1]).toEqual({
      id: ID,
      body: { name: 'Copy' },
    });
  });

  it('malformed JSON is 400, never read as an empty body', async () => {
    const res = await list.POST(req('/forms', 'POST', '{not json'));
    expect(res.status).toBe(400);
    expect(service.createForm).not.toHaveBeenCalled();
  });

  it('a service error inside the idempotent handler is an envelope', async () => {
    service.createForm.mockRejectedValue(
      new FormsValidationError([{ code: 'identity_required' }])
    );
    const res = await list.POST(req('/forms', 'POST', { template: 'x' }));
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error.code).toBe('validation_failed');
    expect(json.error.details.issues).toHaveLength(1);
  });
});

describe('envelopes and serializers', () => {
  it('another account → 404 not_found', async () => {
    service.getForm.mockRejectedValue(notFound('Form'));
    const res = await one.GET(req(`/forms/${ID}`), params());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'Form not found' },
    });
  });

  it('wrong state → 409 invalid_state', async () => {
    service.transitionForm.mockRejectedValue(
      invalidState('Form is archived', { status: 'archived' })
    );
    const res = await unpublish.POST(
      req(`/forms/${ID}/unpublish`, 'POST'),
      params()
    );
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('invalid_state');
  });

  it('each transition route passes its own transition', async () => {
    for (const [name, mod] of [
      ['publish', publish],
      ['unpublish', unpublish],
      ['archive', archive],
      ['restore', restore],
    ] as const) {
      await mod.POST(req(`/forms/${ID}/${name}`, 'POST'), params());
    }
    expect(service.transitionForm.mock.calls.map((c) => c[1])).toEqual([
      { id: ID, transition: 'publish' },
      { id: ID, transition: 'unpublish' },
      { id: ID, transition: 'archive' },
      { id: ID, transition: 'restore' },
    ]);
  });

  it('DELETE answers { id, deleted }', async () => {
    const res = await one.DELETE(req(`/forms/${ID}`, 'DELETE'), params());
    expect(await res.json()).toEqual({ data: { id: ID, deleted: true } });
  });

  it('the list cursor encodes the last item', async () => {
    service.listForms.mockResolvedValue({ items: [FORM], hasMore: true });
    const res = await list.GET(req('/forms?limit=1'));
    const json = await res.json();
    expect(json.data).toHaveLength(1);
    expect(typeof json.meta.next_cursor).toBe('string');
  });

  it('an unknown ?status= is 400', async () => {
    const res = await list.GET(req('/forms?status=bogus'));
    expect(res.status).toBe(400);
    expect(service.listForms).not.toHaveBeenCalled();
  });

  it('one response: contact instead of the embed, never cached', async () => {
    const res = await response.GET(
      req(`/forms/${ID}/responses/${RID}`),
      params({ rid: RID })
    );
    expect(res.headers.get('Cache-Control')).toBe('private, no-store');
    const json = await res.json();
    expect(json.data.contact).toEqual({ id: 'c1', name: 'Ana', phone: '+55' });
    expect(json.data).not.toHaveProperty('contacts');
    expect(json.data.files).toEqual([]);
  });

  it('responses/delete runs without confirm_name, on the key client', async () => {
    const res = await responsesDelete.POST(
      req(`/forms/${ID}/responses/delete`, 'POST', { ids: [RID] }),
      params()
    );
    expect(await res.json()).toEqual({
      data: { deleted: 2, files_removed: 1 },
    });
    expect(service.deleteFormResponses.mock.calls[0][1]).toMatchObject({
      id: ID,
      body: { ids: [RID] },
      requireConfirmName: false,
      storageAdmin: KEY.supabase,
    });
  });
});

describe('POST /forms/{id}/links', () => {
  it('uses the deployment public origin, not the caller host', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://crm.example/');
    const res = await links.POST(
      req(
        `/forms/${ID}/links`,
        'POST',
        { contact_id: 'c1' },
        { 'x-forwarded-host': 'evil.test' }
      ),
      params()
    );
    expect(res.status).toBe(200);
    expect(service.createFormLink.mock.calls[0][1]).toMatchObject({
      id: ID,
      origin: 'https://crm.example',
      defaultSource: 'api',
      allowGeneric: true,
    });
    expect((await res.json()).data.contact_id).toBe('c1');
  });

  it('without a body is the generic link (contact_id null)', async () => {
    const res = await links.POST(req(`/forms/${ID}/links`, 'POST'), params());
    expect(service.createFormLink.mock.calls[0][1].body).toEqual({});
    expect((await res.json()).data.contact_id).toBeNull();
  });

  it('is not dry-run capable and not charged to the config budget', async () => {
    await links.POST(req(`/forms/${ID}/links`, 'POST', {}), params());
    expect(requireConfigWriteBudget).not.toHaveBeenCalled();
    expect(apiServiceCtx.mock.calls[0][1]).toBeUndefined();
  });
});
