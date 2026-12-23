import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 090 Q-25 — as rotas de template do painel recusam, na gravação, um
// `header_media_url` do bucket privado de OUTRA conta: quem envia o
// template depois assina essa URL com service_role. Em DRY_RUN (sem Meta)
// para exercitar só a rota.

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const TEMPLATE_ID = 'cccccccc-0000-4000-8000-000000000003';

const h = vi.hoisted(() => ({
  writes: [] as { table: string; op: string; values: unknown }[],
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }),
    },
    from: (table: string) => {
      let op = 'select';
      let values: unknown;
      const result = () => {
        if (op !== 'select') h.writes.push({ table, op, values });
        if (table === 'profiles')
          return {
            data: { account_id: A, account_role: 'admin' },
            error: null,
          };
        if (table === 'accounts')
          return { data: { id: A, name: 'Conta A' }, error: null };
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
        limit: () => b,
        upsert: (v: unknown) => ((op = 'upsert'), (values = v), b),
        update: (v: unknown) => ((op = 'update'), (values = v), b),
        single: async () => result(),
        maybeSingle: async () => result(),
        then: (f: (v: unknown) => unknown) => Promise.resolve(result()).then(f),
      };
      return b;
    },
  }),
}));

vi.mock('@/lib/notifications/emit', () => ({ emitSystemEvent: vi.fn() }));
vi.mock('@/lib/whatsapp/cloud-channels', () => ({
  resolveCloudConfig: async () => ({ config: { waba_id: 'waba-1' } }),
  resolveCloudConfigForWaba: async () => ({ config: { waba_id: 'waba-1' } }),
}));

import { POST as submit } from './submit/route';
import { PATCH as edit } from './[id]/route';

const BASE = 'https://proj.supabase.co/storage/v1/object/public/chat-media';

function payload(headerMediaUrl: string) {
  return {
    name: 'promo',
    category: 'Marketing',
    language: 'pt_BR',
    header_type: 'image',
    header_media_url: headerMediaUrl,
    body_text: 'Olá',
  };
}

const req = (method: string, body: unknown) =>
  new Request('http://x/api/whatsapp/templates', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const callSubmit = (url: string) => submit(req('POST', payload(url)));
const callEdit = (url: string) =>
  edit(req('PATCH', payload(url)), {
    params: Promise.resolve({ id: TEMPLATE_ID }),
  });

beforeEach(() => {
  vi.stubEnv('WHATSAPP_TEMPLATES_DRY_RUN', 'true');
  h.writes = [];
});
afterEach(() => vi.unstubAllEnvs());

describe.each([
  ['POST /api/whatsapp/templates/submit', callSubmit],
  ['PATCH /api/whatsapp/templates/[id]', callEdit],
])('%s — mídia de cabeçalho (Q-25)', (_name, call) => {
  it('arquivo de outra conta → 400 header_media_not_in_account, nada gravado', async () => {
    const res = await call(`${BASE}/account-${B}/1-x.png`);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: 'header_media_not_in_account',
    });
    expect(h.writes).toHaveLength(0);
  });

  it('caminho que desvia para outra conta → 400, nada gravado', async () => {
    const res = await call(`${BASE}/account-${A}/%2e%2e/account-${B}/x.png`);
    expect(res.status).toBe(400);
    expect(h.writes).toHaveLength(0);
  });

  it('arquivo desta conta grava normalmente', async () => {
    const res = await call(`${BASE}/account-${A}/1-x.png`);
    expect(res.status).toBe(200);
    expect(h.writes).toHaveLength(1);
  });

  it('URL externa grava normalmente', async () => {
    const res = await call('https://cdn.example.com/x.png');
    expect(res.status).toBe(200);
    expect(h.writes).toHaveLength(1);
  });
});
