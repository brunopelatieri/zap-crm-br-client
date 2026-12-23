/**
 * Exclusão de instância (`deleteEvolutionInstance` e
 * `deleteInstanceOnVpsByRemoteId`), com o `client.ts` REAL e só o `fetch`
 * mockado: o que importa aqui é a resposta HTTP do servidor virar, ou não,
 * autorização para apagar o nosso lado.
 *
 * O Evolution Go responde `500 "record not found"` quando a instância já não
 * existe. Um 404 nesse path é proxy ou rota errada — apagar a linha por causa
 * dele deixaria a instância conectada na VPS e sem dono no banco.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EvolutionConfig } from './config';

const config: EvolutionConfig = {
  apiUrl: 'https://evo.example.com',
  globalApiKey: 'global-key',
  maxInstancesPerAccount: 3,
  maxInstancesTotal: 20,
  instancePrefix: 'zapcrm',
  webhookPublicUrl: null,
  requestTimeoutMs: 15_000,
  mediaRequestTimeoutMs: 60_000,
};

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (v: string) => v,
  encrypt: (v: string) => v,
}));

vi.mock('@/lib/evolution/config', () => ({
  readEvolutionConfig: () => config,
}));

interface RecordedOp {
  table: string;
  /** `fetch` marca a chamada à VPS na mesma linha do tempo das queries. */
  verb: 'select' | 'update' | 'delete' | 'fetch';
  payload?: unknown;
  filters: Array<[string, ...unknown[]]>;
}

type Result = { data?: unknown; error?: unknown };

/** Fake com FILA por `tabela.verbo`, no padrão de `instances.test.ts`. */
function makeDb(queues: Record<string, Result[]>) {
  const ops: RecordedOp[] = [];
  const pending = new Map<string, Result[]>(
    Object.entries(queues).map(([k, v]) => [k, [...v]])
  );

  function builder(table: string) {
    const op: RecordedOp = { table, verb: 'select', filters: [] };
    let recorded = false;
    const settle = (): Result => {
      if (!recorded) {
        ops.push(op);
        recorded = true;
      }
      const next = pending.get(`${table}.${op.verb}`)?.shift();
      return next ?? { data: null, error: null };
    };

    const chain: Record<string, unknown> = {
      then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
        return Promise.resolve(settle()).then(resolve, reject);
      },
      update: (payload?: unknown) => {
        op.verb = 'update';
        op.payload = payload;
        return chain;
      },
      delete: () => {
        op.verb = 'delete';
        return chain;
      },
      select: () => chain,
      eq: (...args: unknown[]) => {
        op.filters.push(['eq', ...args]);
        return chain;
      },
      maybeSingle: () => Promise.resolve(settle()),
    };
    return chain;
  }

  return { client: { from: (t: string) => builder(t) }, ops };
}

let currentDb = makeDb({});
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => currentDb.client,
}));

import {
  deleteEvolutionInstance,
  deleteInstanceOnVpsByRemoteId,
  InstanceNotFoundError,
} from './instances';

/**
 * Banco com a instância `inst-1` da conta `acct-1` pronta para excluir.
 * `attempts` enfileira as leituras para mais de uma chamada.
 */
function dbWithInstance(over: Record<string, Result[]> = {}, attempts = 1) {
  const reads = (result: Result) => Array<Result>(attempts).fill(result);
  return makeDb({
    'evolution_instances.select': reads({
      data: {
        id: 'inst-1',
        channel_id: 'chan-1',
        account_id: 'acct-1',
        remote_instance_id: '3f2b8c1e-5d47-4a90-9c36-7e1d2f4a6b58',
        remote_instance_name: 'zapcrm-acct-1-comercial',
      },
    }),
    'channels.select': reads({ data: { name: 'Comercial' } }),
    'evolution_instance_secrets.select': reads({
      data: { instance_token_encrypted: 'instance-token' },
    }),
    ...over,
  });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const gone = () => jsonResponse(500, { error: 'record not found' });
const serverError = () => jsonResponse(500, { error: 'internal error' });
const proxyNotFound = () =>
  new Response('404 page not found', {
    status: 404,
    headers: { 'content-type': 'text/plain' },
  });

let fetchMock: ReturnType<typeof vi.fn>;

function respondWith(response: Response) {
  fetchMock.mockImplementationOnce(async () => {
    currentDb.ops.push({ table: 'vps', verb: 'fetch', filters: [] });
    return response;
  });
}

function opsFor(table: string, verb: RecordedOp['verb']) {
  return currentDb.ops.filter((o) => o.table === table && o.verb === verb);
}

/** Tudo que não é leitura, na ordem em que aconteceu. */
function effects() {
  return currentDb.ops
    .filter((o) => o.verb !== 'select')
    .map((o) => `${o.table}.${o.verb}`);
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('deleteEvolutionInstance', () => {
  function expectRemovedLocally() {
    const deletes = opsFor('evolution_instances', 'delete');
    expect(deletes).toHaveLength(1);
    expect(deletes[0].filters).toEqual([['eq', 'id', 'inst-1']]);

    const updates = opsFor('channels', 'update');
    expect(updates.length).toBeGreaterThan(0);
    for (const update of updates) {
      expect(update.payload).toEqual({
        status: 'disabled',
        status_detail: 'Instância excluída pelo operador',
      });
      expect(update.filters).toEqual([['eq', 'id', 'chan-1']]);
    }
    // O canal é preservado: conversas apontam para ele.
    expect(opsFor('channels', 'delete')).toHaveLength(0);
  }

  it('500 "record not found": apaga a linha e deixa o canal disabled', async () => {
    currentDb = dbWithInstance();
    respondWith(gone());

    await deleteEvolutionInstance('acct-1', 'inst-1');

    expectRemovedLocally();
  });

  it('200: mesmo resultado, com DELETE usando a chave global e o id remoto', async () => {
    currentDb = dbWithInstance();
    respondWith(jsonResponse(200, { message: 'success' }));

    await deleteEvolutionInstance('acct-1', 'inst-1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://evo.example.com/instance/delete/3f2b8c1e-5d47-4a90-9c36-7e1d2f4a6b58'
    );
    expect(init.method).toBe('DELETE');
    expect(init.headers).toEqual({ apikey: 'global-key' });
    expectRemovedLocally();
  });

  it('desabilita o canal antes e depois de apagar a linha, só após a VPS responder', async () => {
    currentDb = dbWithInstance();
    respondWith(jsonResponse(200, { message: 'success' }));

    await deleteEvolutionInstance('acct-1', 'inst-1');

    expect(effects()).toEqual([
      'vps.fetch',
      'channels.update',
      'evolution_instances.delete',
      'channels.update',
    ]);
  });

  it.each([
    ['outro 500', serverError, 500],
    ['404 "page not found"', proxyNotFound, 404],
  ])('%s: rejeita sem tocar no banco', async (_label, response, status) => {
    currentDb = dbWithInstance();
    respondWith(response());

    await expect(
      deleteEvolutionInstance('acct-1', 'inst-1')
    ).rejects.toMatchObject({
      name: 'EvolutionApiError',
      kind: 'channel_unavailable',
      status,
    });

    expect(effects()).toEqual(['vps.fetch']);
  });

  it('falha ao desabilitar o canal: rejeita e NÃO apaga a linha', async () => {
    currentDb = dbWithInstance({
      'channels.update': [{ error: { message: 'boom' } }],
    });
    respondWith(gone());

    await expect(deleteEvolutionInstance('acct-1', 'inst-1')).rejects.toThrow(
      'failed to disable the channel: boom'
    );

    expect(opsFor('evolution_instances', 'delete')).toHaveLength(0);
  });

  /** Leituras para duas tentativas, com o 1º DELETE da linha falhando. */
  function dbWithFailingRowDelete() {
    return dbWithInstance(
      { 'evolution_instances.delete': [{ error: { message: 'timeout' } }] },
      2
    );
  }

  it('falha ao apagar a linha: rejeita com o canal já disabled', async () => {
    currentDb = dbWithFailingRowDelete();
    respondWith(jsonResponse(200, { message: 'success' }));

    await expect(deleteEvolutionInstance('acct-1', 'inst-1')).rejects.toThrow(
      'failed to remove evolution_instances row: timeout'
    );

    expect(effects()).toEqual([
      'vps.fetch',
      'channels.update',
      'evolution_instances.delete',
    ]);
    expect(opsFor('channels', 'update')[0].payload).toMatchObject({
      status: 'disabled',
    });
  });

  it('segunda tentativa, com "record not found" na VPS, apaga a linha', async () => {
    currentDb = dbWithFailingRowDelete();
    respondWith(jsonResponse(200, { message: 'success' }));
    respondWith(gone());

    await expect(deleteEvolutionInstance('acct-1', 'inst-1')).rejects.toThrow();
    await expect(
      deleteEvolutionInstance('acct-1', 'inst-1')
    ).resolves.toBeUndefined();

    expect(effects().slice(3)).toEqual([
      'vps.fetch',
      'channels.update',
      'evolution_instances.delete',
      'channels.update',
    ]);
    expect(opsFor('evolution_instances', 'delete')[1].filters).toEqual([
      ['eq', 'id', 'inst-1'],
    ]);
  });

  it('instância de outra conta: InstanceNotFoundError sem chamar a VPS', async () => {
    currentDb = makeDb({});

    await expect(
      deleteEvolutionInstance('acct-1', 'inst-1')
    ).rejects.toBeInstanceOf(InstanceNotFoundError);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(effects()).toEqual([]);
    // `supabaseAdmin` ignora RLS: este filtro é a única barreira de tenancy.
    const [lookup] = opsFor('evolution_instances', 'select');
    expect(lookup.filters).toContainEqual(['eq', 'id', 'inst-1']);
    expect(lookup.filters).toContainEqual(['eq', 'account_id', 'acct-1']);
  });
});

describe('deleteInstanceOnVpsByRemoteId', () => {
  it('500 "record not found" conta como excluída (null)', async () => {
    respondWith(gone());

    await expect(
      deleteInstanceOnVpsByRemoteId(
        config,
        '3f2b8c1e-5d47-4a90-9c36-7e1d2f4a6b58'
      )
    ).resolves.toBeNull();
  });

  it.each([
    ['outro 500', serverError, 'internal error'],
    ['404 "page not found"', proxyNotFound, '404 page not found'],
  ])('%s: devolve a mensagem de erro', async (_label, response, message) => {
    respondWith(response());

    await expect(
      deleteInstanceOnVpsByRemoteId(
        config,
        '3f2b8c1e-5d47-4a90-9c36-7e1d2f4a6b58'
      )
    ).resolves.toBe(message);
  });
});
