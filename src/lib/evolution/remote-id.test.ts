/**
 * `remote_instance_id` só entra no path da VPS se for um UUID — ele sai do
 * banco e vai, com a chave global, para `/instance/delete/:id`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const UUID = '294425af-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

const CONFIG = {
  apiUrl: 'https://evolution.test',
  globalApiKey: 'global-key',
  requestTimeoutMs: 1000,
};

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (v: string) => v,
  encrypt: (v: string) => v,
}));

vi.mock('@/lib/evolution/config', () => ({
  readEvolutionConfig: () => CONFIG,
}));

let remoteId = UUID;
const writes: string[] = [];

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      const rows: Record<string, unknown> = {
        evolution_instances: {
          id: 'inst-1',
          channel_id: 'chan-1',
          account_id: 'acct-1',
          remote_instance_id: remoteId,
          remote_instance_name: 'zapcrm_x',
        },
        channels: { name: 'Comercial' },
        evolution_instance_secrets: { instance_token_encrypted: 'token' },
      };
      const chain: Record<string, unknown> = {
        select: () => chain,
        eq: () => chain,
        update: () => {
          writes.push(`${table}.update`);
          return chain;
        },
        delete: () => {
          writes.push(`${table}.delete`);
          return chain;
        },
        maybeSingle: () =>
          Promise.resolve({ data: rows[table] ?? null, error: null }),
        then: (resolve: (v: unknown) => unknown) =>
          Promise.resolve({ data: null, error: null }).then(resolve),
      };
      return chain;
    },
  }),
}));

import {
  deleteEvolutionInstance,
  deleteInstanceOnVpsByRemoteId,
  patchInstance,
} from './instances';
import {
  assertRemoteInstanceId,
  InvalidRemoteInstanceIdError,
} from './remote-id';

const ADVERSARIAL = [
  '',
  'remote-1',
  '../all',
  `${UUID}/../all`,
  `${UUID}?force=true`,
  `${UUID}#x`,
  `${UUID}\n`,
  `%2e%2e%2f${UUID}`,
];

const fetchMock = vi.fn();

beforeEach(() => {
  remoteId = UUID;
  writes.length = 0;
  fetchMock.mockReset().mockResolvedValue(
    new Response('{"message":"ok"}', {
      headers: { 'content-type': 'application/json' },
    })
  );
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('assertRemoteInstanceId', () => {
  it('devolve o UUID, em qualquer caixa', () => {
    expect(assertRemoteInstanceId(UUID)).toBe(UUID);
    expect(assertRemoteInstanceId(UUID.toUpperCase())).toBe(UUID.toUpperCase());
  });

  it.each(ADVERSARIAL)('rejeita %j', (value) => {
    expect(() => assertRemoteInstanceId(value)).toThrow(
      InvalidRemoteInstanceIdError
    );
  });
});

describe('chamadas à VPS com o id remoto no path', () => {
  it('exclusão por id remoto: UUID chega à URL', async () => {
    await expect(
      deleteInstanceOnVpsByRemoteId(CONFIG as never, UUID)
    ).resolves.toBeNull();
    expect(fetchMock.mock.calls[0][0]).toBe(
      `https://evolution.test/instance/delete/${UUID}`
    );
  });

  it('exclusão por id remoto: id inválido vira erro, sem requisição', async () => {
    await expect(
      deleteInstanceOnVpsByRemoteId(CONFIG as never, '../all')
    ).resolves.toMatch(/not a UUID/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('excluir instância: id inválido não chama a VPS nem apaga a linha', async () => {
    remoteId = `${UUID}/../all`;

    await expect(deleteEvolutionInstance('acct-1', 'inst-1')).rejects.toThrow(
      InvalidRemoteInstanceIdError
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('excluir instância: UUID segue o fluxo normal', async () => {
    await deleteEvolutionInstance('acct-1', 'inst-1');

    expect(fetchMock.mock.calls[0][0]).toBe(
      `https://evolution.test/instance/delete/${UUID}`
    );
    expect(writes).toContain('evolution_instances.delete');
  });

  it('flags avançadas: id inválido não chama a VPS', async () => {
    remoteId = 'x/../../instance/all';

    await expect(
      patchInstance('acct-1', 'inst-1', {
        advancedSettings: { alwaysOnline: true },
      })
    ).rejects.toThrow(InvalidRemoteInstanceIdError);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });
});
