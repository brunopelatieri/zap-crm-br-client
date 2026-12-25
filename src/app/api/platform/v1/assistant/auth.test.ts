import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// SPEC 091 F4b, §6: com a `requirePlatformApiKey` REAL (só o banco é falso),
//   - chave de CONTA (`wacrm_live_`) nunca abre `/api/platform/v1/assistant/**`
//     (404 uniforme, sem sequer consultar `platform_api_keys`);
//   - sem chave, sem `PLATFORM_OWNER_EMAILS` ou chave revogada → 404;
//   - chave válida de outro escopo (`platform:read`, `platform:accounts:write`)
//     não abre o assistente: 403, e o serviço não roda;
//   - `assistant:read` não escreve; `content` e `config` não leem; cada escrita pede o escopo do seu grupo.

import {
  makeFakeDb,
  type FakeResult,
} from '@/lib/platform/fake-db.test-helper';

let currentDb = makeFakeDb().client;
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => currentDb,
}));
vi.mock('@/lib/platform/assistant/admin/route', () => ({
  schedulePlatformIndexing: vi.fn(),
}));

import { generatePlatformKey } from '@/lib/platform/api-keys';

import { GET as getAssistant, PATCH as patchAssistant } from './route';
import { GET as getVersions } from './prompt-versions/route';
import { POST as postRestore } from './prompt-versions/[id]/restore/route';
import {
  GET as getDocuments,
  POST as postDocument,
} from './knowledge/documents/route';
import { DELETE as deleteDocument } from './knowledge/documents/[id]/route';
import { POST as postSearch } from './knowledge/search/route';
import { GET as getThreads } from './threads/route';
import { GET as getQuality } from './quality/route';
import { GET as getExport } from './quality/export/route';
import { POST as postTest } from './test/route';
import { GET as getEscalations } from './escalations/route';
import { PATCH as patchEscalation } from './escalations/[id]/route';

const OWNER = 'bruno@zapcrmbr.com';
const ID = '44444444-4444-4444-8444-444444444444';
const none = { params: Promise.resolve({}) };
const withId = () => ({ params: Promise.resolve({ id: ID }) });

function req(
  authorization: string | undefined,
  method = 'GET',
  body?: unknown
) {
  return new Request('http://localhost/api/platform/v1/assistant/x', {
    method,
    headers: authorization ? { authorization } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

type Call = (auth: string | undefined) => Promise<Response>;
const READS: [string, Call][] = [
  ['GET /assistant', (a) => getAssistant(req(a), none)],
  ['GET /prompt-versions', (a) => getVersions(req(a), none)],
  ['GET /knowledge/documents', (a) => getDocuments(req(a), none)],
  [
    'POST /knowledge/search',
    (a) => postSearch(req(a, 'POST', { query: 'x' }), none),
  ],
  ['GET /threads', (a) => getThreads(req(a), none)],
  ['GET /quality', (a) => getQuality(req(a), none)],
  ['GET /quality/export', (a) => getExport(req(a), none)],
  ['GET /escalations', (a) => getEscalations(req(a), none)],
];
const WRITES: [string, Call][] = [
  [
    'PATCH /assistant',
    (a) => patchAssistant(req(a, 'PATCH', { is_active: false }), none),
  ],
  ['POST /restore', (a) => postRestore(req(a, 'POST', {}), withId())],
  [
    'POST /knowledge/documents',
    (a) =>
      postDocument(
        req(a, 'POST', { source_type: 'text', title: 't', content: 'c' }),
        none
      ),
  ],
  [
    'DELETE /knowledge/documents/{id}',
    (a) => deleteDocument(req(a, 'DELETE'), withId()),
  ],
  ['POST /test', (a) => postTest(req(a, 'POST', {}), none)],
  [
    'PATCH /escalations/{id}',
    (a) => patchEscalation(req(a, 'PATCH', { resolved: true }), withId()),
  ],
];

// Um id por chave instalada: o limite de taxa é por chave e, com um id só, o
// arquivo inteiro dividiria o mesmo balde.
let installed = 0;
function installKey(scopes: string[], overrides: Record<string, unknown> = {}) {
  const key = generatePlatformKey();
  const lookup: FakeResult = {
    data: {
      id: `11111111-1111-4111-8111-${String(++installed).padStart(12, '0')}`,
      key_prefix: key.prefix,
      key_hash: key.hash,
      scopes,
      created_by: 'user-1',
      created_by_email: OWNER,
      revoked_at: null,
      ...overrides,
    },
  };
  const fake = makeFakeDb({ 'platform_api_keys.select': lookup });
  currentDb = fake.client;
  return { key, fake };
}

const touched = (fake: ReturnType<typeof makeFakeDb>) =>
  fake.ops.map((o) => o.table);

beforeEach(() => {
  vi.stubEnv('PLATFORM_OWNER_EMAILS', OWNER);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('quem não tem chave de plataforma válida só ouve 404', () => {
  it.each([...READS, ...WRITES])(
    '%s: chave de CONTA (wacrm_live_) → 404 e nenhuma tabela consultada',
    async (_n, call) => {
      const fake = makeFakeDb();
      currentDb = fake.client;
      const res = await call(`Bearer wacrm_live_${'A'.repeat(43)}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({
        error: { code: 'not_found', message: 'Not found' },
      });
      expect(fake.ops).toEqual([]);
    }
  );

  it.each([...READS, ...WRITES])(
    '%s: sem cabeçalho → 404',
    async (_n, call) => {
      currentDb = makeFakeDb().client;
      expect((await call(undefined)).status).toBe(404);
    }
  );

  it('PLATFORM_OWNER_EMAILS vazio → 404 mesmo com chave válida', async () => {
    const { key } = installKey(['platform:assistant:read']);
    vi.stubEnv('PLATFORM_OWNER_EMAILS', '');
    expect(
      (await getAssistant(req(`Bearer ${key.plaintext}`), none)).status
    ).toBe(404);
  });

  it('chave revogada → 404', async () => {
    const { key } = installKey(['platform:assistant:config'], {
      revoked_at: '2026-12-01T00:00:00Z',
    });
    expect(
      (await postTest(req(`Bearer ${key.plaintext}`, 'POST', {}), none)).status
    ).toBe(404);
  });
});

describe('escopo errado → 403 (só para chave válida) e o serviço não roda', () => {
  it.each(['platform:read', 'platform:accounts:write'])(
    'chave só com %s não abre nenhuma rota do assistente',
    async (scope) => {
      for (const [name, call] of [...READS, ...WRITES]) {
        const { key, fake } = installKey([scope]);
        const res = await call(`Bearer ${key.plaintext}`);
        expect(res.status, name).toBe(403);
        // Só a busca da chave: nada de `platform_assistant_*`, `platform_kb_*`.
        expect(new Set(touched(fake)), name).toEqual(
          new Set(['platform_api_keys'])
        );
      }
    }
  );

  it('assistant:read lê mas não escreve', async () => {
    for (const [name, call] of WRITES) {
      const { key, fake } = installKey(['platform:assistant:read']);
      const res = await call(`Bearer ${key.plaintext}`);
      expect(res.status, name).toBe(403);
      expect(new Set(touched(fake)), name).toEqual(
        new Set(['platform_api_keys'])
      );
    }
  });

  it.each(['platform:assistant:content', 'platform:assistant:config'])(
    '%s não lê',
    async (scope) => {
      for (const [name, call] of READS) {
        const { key } = installKey([scope]);
        expect((await call(`Bearer ${key.plaintext}`)).status, name).toBe(403);
      }
    }
  );

  // F4B-5: o escopo único `write` virou `content` (prompt, base, escalações) e
  // `config` (modelo, orçamento, liga/desliga, ferramentas, teste).
  const CONTENT_ONLY: [string, Call][] = WRITES.filter(([n]) =>
    [
      'POST /restore',
      'POST /knowledge/documents',
      'DELETE /knowledge/documents/{id}',
      'PATCH /escalations/{id}',
    ].includes(n)
  );
  const CONFIG_ONLY: [string, Call][] = WRITES.filter(
    ([n]) => n === 'POST /test'
  );

  it('rotas de conteúdo: a chave só com config leva 403 e nada além da chave é consultado', async () => {
    expect(CONTENT_ONLY).toHaveLength(4);
    for (const [name, call] of CONTENT_ONLY) {
      const { key, fake } = installKey(['platform:assistant:config']);
      expect((await call(`Bearer ${key.plaintext}`)).status, name).toBe(403);
      expect(new Set(touched(fake)), name).toEqual(
        new Set(['platform_api_keys'])
      );
    }
  });

  it('rotas de configuração: a chave só com content leva 403', async () => {
    expect(CONFIG_ONLY).toHaveLength(1);
    for (const [name, call] of CONFIG_ONLY) {
      const { key, fake } = installKey(['platform:assistant:content']);
      expect((await call(`Bearer ${key.plaintext}`)).status, name).toBe(403);
      expect(new Set(touched(fake)), name).toEqual(
        new Set(['platform_api_keys'])
      );
    }
  });

  it('PATCH /assistant: cada campo pede o escopo do seu grupo, antes de gravar', async () => {
    const patch = (scopes: string[], body: unknown) => {
      const { key, fake } = installKey(scopes);
      return patchAssistant(
        req(`Bearer ${key.plaintext}`, 'PATCH', body),
        none
      ).then((res) => ({ res, fake }));
    };
    // content-only mandando modelo/orçamento/liga: 403, nada gravado.
    for (const body of [
      { model: 'm' },
      { is_active: true },
      { daily_token_budget: 10 },
      { system_prompt: 'p', is_active: true },
    ]) {
      const { res, fake } = await patch(['platform:assistant:content'], body);
      expect(res.status, JSON.stringify(body)).toBe(403);
      expect(new Set(touched(fake))).toEqual(new Set(['platform_api_keys']));
    }
    // config-only mandando prompt: 403.
    for (const body of [
      { system_prompt: 'p' },
      { system_prompt: 'p', model: 'm' },
    ]) {
      const { res, fake } = await patch(['platform:assistant:config'], body);
      expect(res.status, JSON.stringify(body)).toBe(403);
      expect(new Set(touched(fake))).toEqual(new Set(['platform_api_keys']));
    }
    // Sem nenhum dos dois: 403 antes de ler o corpo.
    expect(
      (await patch(['platform:assistant:read'], { model: 'm' })).res.status
    ).toBe(403);
  });

  it('assistant:read abre a leitura de verdade (cadeia real até o serviço)', async () => {
    const { key } = installKey(['platform:assistant:read']);
    const res = await getVersions(req(`Bearer ${key.plaintext}`), none);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { versions: [] } });
  });
});
