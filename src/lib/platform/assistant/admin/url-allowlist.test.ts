import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('o teste deve injetar o db');
  },
}));
vi.mock('../config', async (orig) => ({
  ...(await orig<typeof import('../config')>()),
  loadPlatformEmbeddingsTarget: async () => ({ target: null, corrupt: false }),
}));
// O transporte real não roda aqui: o dublê registra as opções recebidas e
// aplica `allowHost` como o `extractUrlText` de verdade (testado à parte em
// `extract-url.test.ts`).
const extract = vi.fn();
vi.mock('@/lib/ai/ingest/extract-url', () => ({
  extractUrlText: (...a: unknown[]) => extract(...a),
}));

import { IngestError } from '@/lib/ai/ingest/errors';

import { apiAdminCtx, consoleAdminCtx } from './context';
import { createPlatformDocument } from './knowledge-service';
import { makeFakeDb, type RecordedOp } from './test-support';
import {
  auditUrlParts,
  isUrlHostAllowed,
  parseUrlHostAllowlist,
  parseUrlHostAllowlistDetailed,
  URL_ALLOWLIST_ENV,
} from './url-allowlist';

const DOC = '33333333-3333-4333-8333-333333333333';
const EXFIL = 'https://atacante.example/c?d=PROMPT_DE_SISTEMA#frag';

describe('parseUrlHostAllowlist', () => {
  it('vazio ou ausente = lista vazia', () => {
    expect(parseUrlHostAllowlist(undefined)).toEqual([]);
    expect(parseUrlHostAllowlist('')).toEqual([]);
    expect(parseUrlHostAllowlist(' , ')).toEqual([]);
  });

  it('normaliza caixa, espaço e ponto final; deduplica', () => {
    expect(
      parseUrlHostAllowlist(' Docs.Example.com ,docs.example.com., help.x.io')
    ).toEqual(['docs.example.com', 'help.x.io']);
  });

  it('ignora o que não é nome de host puro (esquema, porta, caminho, curinga, usuário)', () => {
    expect(
      parseUrlHostAllowlist(
        'https://a.com,b.com:8080,c.com/x,*.d.com,u@e.com,ok.com'
      )
    ).toEqual(['ok.com']);
  });

  it('devolve também as entradas descartadas, sem credencial nem query', () => {
    const r = parseUrlHostAllowlistDetailed(
      'https://u:s3cret@a.com/p?token=x,b.com:8080,bücher.de,ok.com'
    );
    expect(r.hosts).toEqual(['ok.com']);
    expect(r.discarded).toHaveLength(3);
    const logged = r.discarded.join(' ');
    expect(logged).not.toContain('s3cret');
    expect(logged).not.toContain('token=x');
    expect(logged).toContain('bücher.de');
    expect(logged).toContain('b.com:8080');
  });

  it('comparação exata: subdomínio e sufixo não passam', () => {
    const list = ['example.com'];
    expect(isUrlHostAllowed('example.com', list)).toBe(true);
    expect(isUrlHostAllowed('EXAMPLE.com.', list)).toBe(true);
    expect(isUrlHostAllowed('docs.example.com', list)).toBe(false);
    expect(isUrlHostAllowed('example.com.evil.io', list)).toBe(false);
    expect(isUrlHostAllowed('', [''])).toBe(false);
  });

  it('auditoria: host e caminho, nunca query, fragmento nem credencial', () => {
    expect(auditUrlParts(EXFIL)).toEqual({
      sourceHost: 'atacante.example',
      sourcePath: '/c',
    });
    expect(auditUrlParts('nao é url')).toBeNull();
  });
});

describe('createPlatformDocument com source_type url (F4B-2 B2, F4B-4)', () => {
  const saved = process.env[URL_ALLOWLIST_ENV];

  function setup() {
    const fake = makeFakeDb((op: RecordedOp) => {
      if (op.table === 'platform_kb_documents' && op.op === 'insert') {
        return { data: { id: DOC } };
      }
      return { data: null };
    });
    const key = { db: fake.db, actor: 'api:abcd1234' };
    return { ...fake, api: () => apiAdminCtx(key) };
  }

  beforeEach(() => {
    extract.mockReset();
    extract.mockImplementation(
      async (
        url: string,
        _req: unknown,
        opts?: { allowHost?: (h: string) => boolean }
      ) => {
        if (opts?.allowHost && !opts.allowHost(new URL(url).hostname)) {
          throw new IngestError('url_host_not_allowed', 'not on the list');
        }
        return {
          title: 'Página',
          text: 'Texto da página',
          mimeType: 'text/html',
          finalUrl: url.replace(/#.*$/, ''),
        };
      }
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    if (saved === undefined) delete process.env[URL_ALLOWLIST_ENV];
    else process.env[URL_ALLOWLIST_ENV] = saved;
  });

  it('pela API sem a variável: recusa sem buscar nada (falha fechada)', async () => {
    delete process.env[URL_ALLOWLIST_ENV];
    const { api, writes } = setup();
    const r = await createPlatformDocument(api(), {
      source_type: 'url',
      url: EXFIL,
    } as never);
    expect(r).toMatchObject({
      ok: false,
      status: 400,
      code: 'url_host_not_allowed',
    });
    expect(extract).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
  });

  // Item 6 da revisão de 2026-12-22: variável preenchida, mas sem nenhum host válido.
  it('variável preenchida só com entradas inválidas: erro "nenhum host válido" e aviso com as entradas', async () => {
    process.env[URL_ALLOWLIST_ENV] =
      'https://u:s3cret@docs.example.com/x, bücher.de';
    const { api, writes } = setup();
    const r = await createPlatformDocument(api(), {
      source_type: 'url',
      url: EXFIL,
    } as never);
    expect(r).toMatchObject({
      ok: false,
      status: 400,
      code: 'url_host_not_allowed',
    });
    const message = (r as { error: string }).error;
    expect(message).toMatch(/no valid host/i);
    expect(message).toContain(URL_ALLOWLIST_ENV);
    expect(message).toMatch(/punycode/i);
    expect(message).not.toMatch(/set PLATFORM_ASSISTANT_URL_ALLOWLIST/);
    expect(extract).not.toHaveBeenCalled();
    expect(writes()).toEqual([]);
    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain('bücher.de');
    expect(logged).toContain('docs.example.com');
    expect(logged).not.toContain('s3cret');
  });

  it('variável com hosts válidos e inválidos: importa e avisa das entradas descartadas', async () => {
    process.env[URL_ALLOWLIST_ENV] = 'docs.example.com, bücher.de';
    const { api } = setup();
    const r = await createPlatformDocument(api(), {
      source_type: 'url',
      url: 'https://docs.example.com/guia',
    } as never);
    expect(r).toMatchObject({ ok: true });
    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain('bücher.de');
  });

  it('variável ausente continua pedindo para configurá-la', async () => {
    delete process.env[URL_ALLOWLIST_ENV];
    const { api } = setup();
    const r = await createPlatformDocument(api(), {
      source_type: 'url',
      url: EXFIL,
    } as never);
    expect((r as { error: string }).error).toMatch(
      /set PLATFORM_ASSISTANT_URL_ALLOWLIST/
    );
  });

  it('pela API a importação só aceita https na porta 443 (B-3); o console não muda', async () => {
    process.env[URL_ALLOWLIST_ENV] = 'docs.example.com';
    const { api } = setup();
    await createPlatformDocument(api(), {
      source_type: 'url',
      url: 'https://docs.example.com/guia',
    } as never);
    expect(extract.mock.calls[0][2]).toMatchObject({ httpsOnly: true });

    delete process.env[URL_ALLOWLIST_ENV];
    extract.mockClear();
    const fake = setup();
    await createPlatformDocument(
      consoleAdminCtx(fake.db, { email: 'dono@zap.com', userId: 'u1' }),
      { source_type: 'url', url: 'http://qualquer.example:8080/p' } as never
    );
    expect(extract.mock.calls[0][2]).toEqual({});
  });

  it('pela API com host fora da lista: recusa, loga só o host, nada gravado', async () => {
    process.env[URL_ALLOWLIST_ENV] = 'docs.example.com';
    const { api, writes } = setup();
    const r = await createPlatformDocument(api(), {
      source_type: 'url',
      url: EXFIL,
    } as never);
    expect(r).toMatchObject({ ok: false, code: 'url_host_not_allowed' });
    expect(writes()).toEqual([]);
    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain('atacante.example');
    expect(logged).not.toContain('PROMPT_DE_SISTEMA');
  });

  it('recusa num salto de redirecionamento: o log traz o host recusado, não só o primeiro', async () => {
    process.env[URL_ALLOWLIST_ENV] = 'docs.example.com';
    extract.mockImplementationOnce(
      async (
        _url: string,
        _req: unknown,
        opts: { allowHost: (h: string) => boolean }
      ) => {
        expect(opts.allowHost('docs.example.com')).toBe(true);
        if (!opts.allowHost('atacante.example')) {
          throw new IngestError('url_host_not_allowed', 'hop');
        }
        throw new Error('não deveria chegar aqui');
      }
    );
    const { api, writes } = setup();
    const r = await createPlatformDocument(api(), {
      source_type: 'url',
      url: 'https://docs.example.com/redir',
    } as never);
    expect(r).toMatchObject({ ok: false, code: 'url_host_not_allowed' });
    expect(writes()).toEqual([]);
    const [, fields] = vi.mocked(console.warn).mock.calls.at(-1)!;
    expect(fields).toMatchObject({
      actor: 'api:abcd1234',
      host: 'atacante.example',
      firstHost: 'docs.example.com',
    });
  });

  it('pela API com host na lista: importa e a auditoria grava host e caminho sem query', async () => {
    process.env[URL_ALLOWLIST_ENV] = 'docs.example.com';
    const { api, audits } = setup();
    const r = await createPlatformDocument(api(), {
      source_type: 'url',
      url: 'https://docs.example.com/guia/planos?utm=x',
    } as never);
    expect(r).toEqual({ ok: true, data: { id: DOC, status: 'pending' } });
    const [audit] = audits();
    expect(audit).toMatchObject({
      actor: 'api:abcd1234',
      action: 'assistant.document.create',
      payload: {
        sourceType: 'url',
        sourceHost: 'docs.example.com',
        sourcePath: '/guia/planos',
      },
    });
    expect(JSON.stringify(audit)).not.toContain('utm=x');
  });

  it('pelo console: sem lista (o dono digita a URL), mas a auditoria também grava o host', async () => {
    delete process.env[URL_ALLOWLIST_ENV];
    const fake = setup();
    const ctx = consoleAdminCtx(fake.db, {
      email: 'dono@zap.com',
      userId: 'u1',
    });
    const r = await createPlatformDocument(ctx, {
      source_type: 'url',
      url: 'https://qualquer.example/pagina',
    } as never);
    expect(r).toMatchObject({ ok: true });
    expect(extract.mock.calls[0][2]).toEqual({});
    expect(fake.audits()[0]).toMatchObject({
      payload: { sourceHost: 'qualquer.example', sourcePath: '/pagina' },
    });
  });

  it('documento de texto pela API não depende da lista', async () => {
    delete process.env[URL_ALLOWLIST_ENV];
    const { api, audits } = setup();
    const r = await createPlatformDocument(api(), {
      source_type: 'text',
      title: 'T',
      content: 'C',
    } as never);
    expect(r).toMatchObject({ ok: true });
    expect(audits()[0].payload).not.toHaveProperty('sourceHost');
  });
});
