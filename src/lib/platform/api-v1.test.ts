import { describe, expect, it } from 'vitest';

import { ApiError } from '@/lib/api/v1/respond';

import { MAX_JSON_BODY_BYTES, readJson, requireKeyScope } from './api-v1';

// F4B-8: `readJson` tinha `request.json()` sem teto de bytes — um corpo de
// centenas de MB era lido inteiro antes de qualquer validação de tamanho.

function post(
  body: string | ReadableStream<Uint8Array>,
  headers: Record<string, string> = {}
) {
  return new Request('http://localhost/api/platform/v1/assistant', {
    method: 'POST',
    body,
    headers,
    // Node exige `duplex` para corpo em fluxo.
    ...(typeof body === 'string' ? {} : { duplex: 'half' }),
  } as RequestInit);
}

function chunks(sizes: number[], onPull?: () => void) {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      onPull?.();
      if (i >= sizes.length) return controller.close();
      controller.enqueue(new Uint8Array(sizes[i++]).fill(0x20));
    },
  });
}

async function rejection(p: Promise<unknown>) {
  try {
    await p;
  } catch (err) {
    return err;
  }
  return null;
}

describe('readJson', () => {
  it('lê um objeto JSON; corpo ausente, inválido, array ou escalar → null', async () => {
    expect(await readJson(post('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJson(post('nao e json'))).toBeNull();
    expect(await readJson(post('[1]'))).toBeNull();
    expect(await readJson(post('"x"'))).toBeNull();
    expect(
      await readJson(new Request('http://localhost/x', { method: 'PATCH' }))
    ).toBeNull();
  });

  it('corpo com BOM UTF-8 (arquivo salvo no Windows) ainda é lido, como no request.json()', async () => {
    const bytes = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode('{"a":"é"}'),
    ]);
    const req = new Request('http://localhost/x', {
      method: 'POST',
      body: bytes,
    });
    expect(await readJson(req)).toEqual({ a: 'é' });
  });

  it('o teto padrão cobre um documento de 500 000 caracteres (4 bytes cada)', () => {
    expect(MAX_JSON_BODY_BYTES).toBeGreaterThanOrEqual(500_000 * 4);
  });

  it('Content-Length acima do teto → 413 payload_too_large sem consumir o corpo', async () => {
    const req = post(chunks([10]), {
      'content-length': String(MAX_JSON_BODY_BYTES + 1),
    });
    const err = await rejection(readJson(req));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 413, code: 'payload_too_large' });
    expect(req.bodyUsed).toBe(false);
  });

  it('sem Content-Length (fluxo em pedaços) que passa do teto → 413 e para de ler', async () => {
    let pulls = 0;
    const req = post(
      chunks([400, 400, 400, 400, 400, 400, 400, 400], () => pulls++)
    );
    const err = await rejection(readJson(req, 1000));
    expect(err).toMatchObject({ status: 413, code: 'payload_too_large' });
    // 3 pedaços já estouram 1 000 bytes; não lê os oito.
    expect(pulls).toBeLessThan(8);
  });

  it('Content-Length que mente (diz pouco, manda muito) também é barrado', async () => {
    const req = post(chunks([600, 600]), { 'content-length': '10' });
    const err = await rejection(readJson(req, 1000));
    expect(err).toMatchObject({ status: 413 });
  });

  it('corpo exatamente no teto passa', async () => {
    const body = JSON.stringify({ a: 'x'.repeat(100 - 8) }); // 100 bytes
    expect(Buffer.byteLength(body)).toBe(100);
    expect(await readJson(post(body), 100)).toMatchObject({
      a: expect.any(String),
    });
  });
});

describe('requireKeyScope (F4B-5)', () => {
  it('lança 403 sem o escopo e passa com ele', () => {
    const key = { scopes: ['platform:assistant:content'] } as never;
    expect(() =>
      requireKeyScope(key, 'platform:assistant:content')
    ).not.toThrow();
    const err = (() => {
      try {
        requireKeyScope(key, 'platform:assistant:config');
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 403, code: 'forbidden' });
    expect((err as ApiError).message).toContain('platform:assistant:config');
  });
});
