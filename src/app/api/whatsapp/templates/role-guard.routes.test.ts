import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Criar, sincronizar, editar e excluir template é de Proprietário/Admin. A
// RLS de `message_templates` só barra a gravação local: a chamada à Meta sai
// antes, com a credencial lida por service_role. Então a rota tem de recusar
// ANTES de ler a credencial. Sem DRY_RUN, para que a Meta (simulada) conte.

const ACCOUNT = 'aaaaaaaa-0000-4000-8000-000000000001';
const TEMPLATE_ID = 'cccccccc-0000-4000-8000-000000000003';

const h = vi.hoisted(() => ({
  role: 'viewer',
  writes: [] as { table: string; op: string }[],
  resolveCloudConfig: vi.fn(),
  submitMessageTemplate: vi.fn(),
  editMessageTemplate: vi.fn(),
  deleteMessageTemplate: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: (table: string) => {
      let op = 'select';
      const result = () => {
        if (op !== 'select') h.writes.push({ table, op });
        if (table === 'profiles')
          return {
            data: { account_id: ACCOUNT, account_role: h.role },
            error: null,
          };
        if (table === 'accounts')
          return { data: { id: ACCOUNT, name: 'Conta' }, error: null };
        if (table === 'message_templates' && op === 'select') {
          return {
            data: {
              id: TEMPLATE_ID,
              name: 'promo',
              status: 'APPROVED',
              meta_template_id: 'meta-1',
              language: 'pt_BR',
              waba_id: 'waba-1',
            },
            error: null,
          };
        }
        return { data: { id: TEMPLATE_ID }, error: null };
      };
      const b: Record<string, unknown> = {
        select: () => b,
        eq: () => b,
        insert: () => ((op = 'insert'), b),
        upsert: () => ((op = 'upsert'), b),
        update: () => ((op = 'update'), b),
        delete: () => ((op = 'delete'), b),
        single: async () => result(),
        maybeSingle: async () => result(),
        then: (f: (v: unknown) => unknown) => Promise.resolve(result()).then(f),
      };
      return b;
    },
  }),
}));

vi.mock('@/lib/notifications/emit', () => ({ emitSystemEvent: vi.fn() }));
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: () => 'token' }));
vi.mock('@/lib/whatsapp/cloud-channels', () => ({
  resolveCloudConfig: h.resolveCloudConfig,
  resolveCloudConfigForWaba: h.resolveCloudConfig,
}));
vi.mock('@/lib/whatsapp/meta-api', () => ({
  submitMessageTemplate: h.submitMessageTemplate,
  editMessageTemplate: h.editMessageTemplate,
  deleteMessageTemplate: h.deleteMessageTemplate,
}));

import { POST as submit } from './submit/route';
import { POST as sync } from './sync/route';
import { DELETE as remove, PATCH as edit } from './[id]/route';

const payload = {
  name: 'promo',
  category: 'Marketing',
  language: 'pt_BR',
  body_text: 'Olá',
};

const req = (method: string, body?: unknown) =>
  new Request('http://x/api/whatsapp/templates', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const params = { params: Promise.resolve({ id: TEMPLATE_ID }) };

const ROUTES = [
  {
    name: 'POST /templates/submit',
    call: () => submit(req('POST', payload)),
    meta: h.submitMessageTemplate,
  },
  {
    name: 'POST /templates/sync',
    call: () => sync(req('POST', {})),
    meta: h.fetch,
  },
  {
    name: 'PATCH /templates/[id]',
    call: () => edit(req('PATCH', payload), params),
    meta: h.editMessageTemplate,
  },
  {
    name: 'DELETE /templates/[id]',
    call: () => remove(req('DELETE'), params),
    meta: h.deleteMessageTemplate,
  },
];

beforeEach(() => {
  vi.stubEnv('WHATSAPP_TEMPLATES_DRY_RUN', 'false');
  vi.stubGlobal('fetch', h.fetch);
  h.writes = [];
  h.resolveCloudConfig.mockReset().mockResolvedValue({
    config: { waba_id: 'waba-1', access_token: 'cifrado', app_id: null },
  });
  h.submitMessageTemplate
    .mockReset()
    .mockResolvedValue({ id: 'meta-2', status: 'PENDING' });
  h.editMessageTemplate.mockReset().mockResolvedValue(undefined);
  h.deleteMessageTemplate.mockReset().mockResolvedValue(undefined);
  h.fetch.mockReset().mockResolvedValue(Response.json({ data: [] }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe.each(ROUTES)('$name — papel', ({ call, meta }) => {
  it.each(['viewer', 'agent'])(
    '%s → 403 sem ler credencial, chamar a Meta ou gravar',
    async (role) => {
      h.role = role;

      const res = await call();

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({
        error: "This action requires the 'admin' role or higher",
      });
      expect(h.resolveCloudConfig).not.toHaveBeenCalled();
      expect(meta).not.toHaveBeenCalled();
      expect(h.writes).toHaveLength(0);
    }
  );

  it.each(['admin', 'owner'])('%s → chega à Meta', async (role) => {
    h.role = role;

    const res = await call();

    expect(res.status).toBe(200);
    expect(meta).toHaveBeenCalledTimes(1);
  });
});
