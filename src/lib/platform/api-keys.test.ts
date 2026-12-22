import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeFakeDb, type FakeResult } from './fake-db.test-helper';

// O cliente `service_role` da autenticação vem daqui; cada teste instala
// o banco falso que quer.
let currentDb = makeFakeDb().client;
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => currentDb,
}));

import { ApiError } from '@/lib/api/v1/respond';
import { RATE_LIMITS } from '@/lib/rate-limit';

import {
  CONSOLE_GRANTABLE_SCOPES,
  PLATFORM_KEY_PREFIX,
  PLATFORM_SCOPES,
  createPlatformKey,
  generatePlatformKey,
  hashPlatformKey,
  hashesEqual,
  listPlatformKeys,
  looksLikePlatformKey,
  requirePlatformApiKey,
  revokePlatformKey,
  validateCreateInput,
} from './api-keys';

const OWNER = 'bruno@zapcrmbr.com';
const KEY = generatePlatformKey();

function keyRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    key_prefix: KEY.prefix,
    key_hash: KEY.hash,
    scopes: ['platform:read'],
    created_by: 'user-1',
    created_by_email: OWNER,
    revoked_at: null,
    ...overrides,
  };
}

function req(authorization?: string) {
  return new Request('http://localhost/api/platform/v1/summary', {
    headers: authorization ? { authorization } : {},
  });
}

async function statusOf(p: Promise<unknown>): Promise<number> {
  try {
    await p;
    return 200;
  } catch (err) {
    if (err instanceof ApiError) return err.status;
    throw err;
  }
}

function installDb(lookup: FakeResult) {
  const fake = makeFakeDb({ 'platform_api_keys.select': lookup });
  currentDb = fake.client;
  return fake;
}

beforeEach(() => {
  vi.stubEnv('PLATFORM_OWNER_EMAILS', OWNER);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('formato da chave', () => {
  it('prefixo próprio, corpo de 43 caracteres, prefixo de exibição de 8', () => {
    expect(KEY.plaintext.startsWith(PLATFORM_KEY_PREFIX)).toBe(true);
    expect(KEY.plaintext).toHaveLength(PLATFORM_KEY_PREFIX.length + 43);
    expect(KEY.prefix).toBe(
      KEY.plaintext.slice(0, PLATFORM_KEY_PREFIX.length + 8)
    );
    expect(KEY.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(KEY.hash).toBe(hashPlatformKey(KEY.plaintext));
    // O prefixo casa com o CHECK de `key_prefix` da 116.
    expect(KEY.prefix).toMatch(/^zapcrm_platform_[A-Za-z0-9_-]{8}$/);
  });

  it('duas chaves nunca saem iguais', () => {
    expect(generatePlatformKey().plaintext).not.toBe(KEY.plaintext);
  });

  it('chave de conta (wacrm_live_) não tem formato de chave de plataforma', () => {
    expect(looksLikePlatformKey(`wacrm_live_${'a'.repeat(43)}`)).toBe(false);
    expect(looksLikePlatformKey(KEY.plaintext)).toBe(true);
    expect(looksLikePlatformKey(`${KEY.plaintext}x`)).toBe(false);
  });

  it('hashesEqual compara em tempo constante e recusa tamanhos diferentes', () => {
    expect(hashesEqual(KEY.hash, KEY.hash)).toBe(true);
    expect(hashesEqual(KEY.hash, '0'.repeat(64))).toBe(false);
    expect(hashesEqual(KEY.hash, 'abc')).toBe(false);
  });
});

describe('A-19: nenhum escopo de exclusão', () => {
  it('a lista de escopos não tem exclusão nem alvo de conta/usuário/membro', () => {
    for (const scope of PLATFORM_SCOPES) {
      expect(scope).not.toMatch(/delete|remove|destroy|purge|erase/i);
      expect(scope.startsWith('platform:')).toBe(true);
    }
  });

  it('o console concede os cinco escopos, nenhum de exclusão (F4B-5: write virou content + config)', () => {
    expect([...CONSOLE_GRANTABLE_SCOPES]).toEqual([
      'platform:read',
      'platform:accounts:write',
      'platform:assistant:read',
      'platform:assistant:content',
      'platform:assistant:config',
    ]);
    expect([...PLATFORM_SCOPES]).toEqual([...CONSOLE_GRANTABLE_SCOPES]);
    const res = validateCreateInput({
      name: 'x',
      scopes: ['platform:accounts:delete'],
    });
    expect(res.ok).toBe(false);
    for (const scope of [
      'platform:assistant:content',
      'platform:assistant:config',
    ]) {
      expect(validateCreateInput({ name: 'x', scopes: [scope] }).ok).toBe(true);
    }
    // O escopo único antigo não existe mais (a 123 o tirou do CHECK).
    expect(
      validateCreateInput({ name: 'x', scopes: ['platform:assistant:write'] })
        .ok
    ).toBe(false);
    expect(
      validateCreateInput({ name: 'x', scopes: ['platform:assistant:delete'] })
        .ok
    ).toBe(false);
  });
});

describe('requirePlatformApiKey — limite por IP antes da consulta (F4B-7)', () => {
  const unknownKey = () => generatePlatformKey().plaintext;
  function reqFrom(ip: string | null, authorization: string) {
    return new Request('http://localhost/api/platform/v1/summary', {
      headers: {
        authorization,
        ...(ip ? { 'x-forwarded-for': `203.0.113.250, ${ip}` } : {}),
      },
    });
  }

  it('o IP que despeja chaves bem formadas desconhecidas leva 429, e o 429 não consulta o banco', async () => {
    const fake = installDb({ data: null });
    const ip = '198.51.100.7';
    const budget = RATE_LIMITS.platformApiPreAuth.limit;
    for (let i = 0; i < budget; i++) {
      expect(
        await statusOf(
          requirePlatformApiKey(
            reqFrom(ip, `Bearer ${unknownKey()}`),
            'platform:read'
          )
        )
      ).toBe(404);
    }
    const lookups = fake.ops.length;
    expect(lookups).toBe(budget);
    expect(
      await statusOf(
        requirePlatformApiKey(
          reqFrom(ip, `Bearer ${unknownKey()}`),
          'platform:read'
        )
      )
    ).toBe(429);
    expect(fake.ops).toHaveLength(lookups);
  });

  it('outro IP não é afetado', async () => {
    installDb({ data: null });
    expect(
      await statusOf(
        requirePlatformApiKey(
          reqFrom('198.51.100.8', `Bearer ${unknownKey()}`),
          'platform:read'
        )
      )
    ).toBe(404);
  });

  it('lixo (sem formato de chave de plataforma) não gasta o balde do IP', async () => {
    installDb({ data: null });
    const ip = '198.51.100.9';
    for (let i = 0; i < RATE_LIMITS.platformApiPreAuth.limit + 5; i++) {
      expect(
        await statusOf(
          requirePlatformApiKey(
            reqFrom(ip, 'Bearer lixo-qualquer'),
            'platform:read'
          )
        )
      ).toBe(404);
    }
    // Uma chave bem formada do mesmo IP ainda passa pelo balde.
    expect(
      await statusOf(
        requirePlatformApiKey(
          reqFrom(ip, `Bearer ${unknownKey()}`),
          'platform:read'
        )
      )
    ).toBe(404);
  });

  it('sem IP identificável o balde não vale (um balde "unknown" global derrubaria todos)', async () => {
    installDb({ data: null });
    for (let i = 0; i < RATE_LIMITS.platformApiPreAuth.limit + 5; i++) {
      expect(
        await statusOf(
          requirePlatformApiKey(
            reqFrom(null, `Bearer ${unknownKey()}`),
            'platform:read'
          )
        )
      ).toBe(404);
    }
  });
});

describe('requirePlatformApiKey — 404 uniforme', () => {
  it('PLATFORM_OWNER_EMAILS vazio → 404 sem tocar no banco', async () => {
    vi.stubEnv('PLATFORM_OWNER_EMAILS', '');
    const fake = installDb({ data: keyRow() });
    expect(
      await statusOf(
        requirePlatformApiKey(req(`Bearer ${KEY.plaintext}`), 'platform:read')
      )
    ).toBe(404);
    expect(fake.ops).toHaveLength(0);
  });

  it('sem cabeçalho → 404', async () => {
    installDb({ data: keyRow() });
    expect(await statusOf(requirePlatformApiKey(req(), 'platform:read'))).toBe(
      404
    );
  });

  it('chave de conta em rota de plataforma → 404, sem consultar', async () => {
    const fake = installDb({ data: keyRow() });
    expect(
      await statusOf(
        requirePlatformApiKey(
          req(`Bearer wacrm_live_${'a'.repeat(43)}`),
          'platform:read'
        )
      )
    ).toBe(404);
    expect(fake.ops).toHaveLength(0);
  });

  it('chave desconhecida → 404', async () => {
    installDb({ data: null });
    expect(
      await statusOf(
        requirePlatformApiKey(req(`Bearer ${KEY.plaintext}`), 'platform:read')
      )
    ).toBe(404);
  });

  it('chave revogada → 404, sem gravar last_used_at', async () => {
    const fake = installDb({
      data: keyRow({ revoked_at: '2026-12-01T00:00:00Z' }),
    });
    expect(
      await statusOf(
        requirePlatformApiKey(req(`Bearer ${KEY.plaintext}`), 'platform:read')
      )
    ).toBe(404);
    expect(fake.updates('platform_api_keys')).toHaveLength(0);
  });

  it('criador que saiu de PLATFORM_OWNER_EMAILS → 404', async () => {
    installDb({ data: keyRow({ created_by_email: 'ex-dono@zapcrmbr.com' }) });
    expect(
      await statusOf(
        requirePlatformApiKey(req(`Bearer ${KEY.plaintext}`), 'platform:read')
      )
    ).toBe(404);
  });

  it('tabela ausente / erro de banco → 404, nunca 500', async () => {
    installDb({ error: { message: 'relation does not exist' } });
    expect(
      await statusOf(
        requirePlatformApiKey(req(`Bearer ${KEY.plaintext}`), 'platform:read')
      )
    ).toBe(404);
  });

  it('a busca é pelo hash, nunca pelo texto da chave', async () => {
    const fake = installDb({ data: keyRow() });
    await requirePlatformApiKey(
      req(`Bearer ${KEY.plaintext}`),
      'platform:read'
    );
    const lookup = fake.ops[0];
    expect(lookup.filters).toContainEqual(['eq', 'key_hash', KEY.hash]);
    expect(JSON.stringify(fake.ops)).not.toContain(KEY.plaintext);
  });
});

describe('requirePlatformApiKey — escopo e sucesso', () => {
  it('chave válida sem o escopo → 403', async () => {
    installDb({ data: keyRow({ scopes: ['platform:read'] }) });
    expect(
      await statusOf(
        requirePlatformApiKey(
          req(`Bearer ${KEY.plaintext}`),
          'platform:accounts:write'
        )
      )
    ).toBe(403);
  });

  it('aceita uma lista de escopos: basta ter UM deles (F4B-5)', async () => {
    installDb({ data: keyRow({ scopes: ['platform:assistant:config'] }) });
    const ctx = await requirePlatformApiKey(req(`Bearer ${KEY.plaintext}`), [
      'platform:assistant:content',
      'platform:assistant:config',
    ]);
    expect(ctx.scopes).toEqual(['platform:assistant:config']);
  });

  it('lista de escopos sem nenhum que a chave tenha → 403 com a lista na mensagem', async () => {
    installDb({ data: keyRow({ scopes: ['platform:assistant:read'] }) });
    const err = await requirePlatformApiKey(req(`Bearer ${KEY.plaintext}`), [
      'platform:assistant:content',
      'platform:assistant:config',
    ]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(403);
    expect((err as ApiError).message).toContain('platform:assistant:content');
    expect((err as ApiError).message).toContain('platform:assistant:config');
  });

  it('sucesso: ator api:<prefixo> e last_used_at gravado', async () => {
    const fake = installDb({
      data: keyRow({ scopes: ['platform:read', 'platform:accounts:write'] }),
    });
    const ctx = await requirePlatformApiKey(
      req(`Bearer ${KEY.plaintext}`),
      'platform:accounts:write'
    );
    expect(ctx.actor).toBe(`api:${KEY.prefix}`);
    expect(ctx.createdByEmail).toBe(OWNER);
    await Promise.resolve();
    expect(fake.updates('platform_api_keys')[0]).toHaveProperty('last_used_at');
  });

  it('aceita o valor sem "Bearer "', async () => {
    installDb({ data: keyRow() });
    const ctx = await requirePlatformApiKey(
      req(KEY.plaintext),
      'platform:read'
    );
    expect(ctx.keyPrefix).toBe(KEY.prefix);
  });
});

describe('gestão pelo console', () => {
  it('createPlatformKey devolve o segredo uma vez e audita sem segredo nem hash', async () => {
    const fake = makeFakeDb({
      'platform_api_keys.select': { count: 0 },
      'platform_api_keys.insert': (op) => ({
        data: {
          id: 'k1',
          name: 'Desktop',
          key_prefix: (op.payload as { key_prefix: string }).key_prefix,
          scopes: ['platform:read'],
          created_by_email: OWNER,
          created_at: '2026-12-09T00:00:00Z',
          last_used_at: null,
          revoked_at: null,
          revoked_by: null,
        },
      }),
    });
    const res = await createPlatformKey(
      fake.client,
      {
        owner: { email: OWNER, userId: 'user-1' },
        body: { name: '  Desktop ', scopes: ['platform:read'] },
      },
      () => KEY
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.secret).toBe(KEY.plaintext);
    expect(res.data.key).not.toHaveProperty('key_hash');

    const inserted = fake.inserts('platform_api_keys')[0];
    expect(inserted.key_hash).toBe(KEY.hash);
    expect(inserted.name).toBe('Desktop');
    expect(JSON.stringify(inserted)).not.toContain(KEY.plaintext);

    const audit = fake.inserts('platform_audit_log')[0];
    expect(audit.actor).toBe(`console:${OWNER}`);
    expect(audit.action).toBe('platform_api_key.create');
    const auditText = JSON.stringify(audit);
    expect(auditText).not.toContain(KEY.plaintext);
    expect(auditText).not.toContain(KEY.hash);
  });

  it('teto de chaves ativas → 409', async () => {
    const fake = makeFakeDb({ 'platform_api_keys.select': { count: 10 } });
    const res = await createPlatformKey(fake.client, {
      owner: { email: OWNER, userId: 'user-1' },
      body: { name: 'x', scopes: ['platform:read'] },
    });
    expect(res).toMatchObject({
      ok: false,
      status: 409,
      code: 'too_many_keys',
    });
    expect(fake.inserts('platform_api_keys')).toHaveLength(0);
  });

  it('listPlatformKeys nunca pede key_hash', async () => {
    const fake = makeFakeDb({ 'platform_api_keys.select': { data: [] } });
    await listPlatformKeys(fake.client);
    expect(JSON.stringify(fake.ops[0].filters)).not.toContain('key_hash');
  });

  it('revogar grava revoked_by e audita; de novo é idempotente sem auditoria', async () => {
    const row = {
      id: 'k1',
      name: 'Desktop',
      key_prefix: KEY.prefix,
      scopes: ['platform:read'],
      created_by_email: OWNER,
      created_at: '2026-12-09T00:00:00Z',
      last_used_at: null,
      revoked_at: '2026-12-09T01:00:00Z',
      revoked_by: `console:${OWNER}`,
    };
    const first = makeFakeDb({ 'platform_api_keys.update': { data: row } });
    const res = await revokePlatformKey(first.client, {
      keyId: 'k1',
      ownerEmail: OWNER,
    });
    expect(res.ok).toBe(true);
    expect(first.updates('platform_api_keys')[0].revoked_by).toBe(
      `console:${OWNER}`
    );
    expect(first.inserts('platform_audit_log')[0].action).toBe(
      'platform_api_key.revoke'
    );

    const again = makeFakeDb({
      'platform_api_keys.update': { data: null },
      'platform_api_keys.select': { data: row },
    });
    const res2 = await revokePlatformKey(again.client, {
      keyId: 'k1',
      ownerEmail: OWNER,
    });
    expect(res2.ok).toBe(true);
    expect(again.inserts('platform_audit_log')).toHaveLength(0);
  });
});
