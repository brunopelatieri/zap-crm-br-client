import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  parseListParams,
  encodeCursor,
  decodeCursor,
  keysetFilter,
  buildPage,
  DEFAULT_LIMIT,
  MAX_LIMIT,
} from './pagination';

const req = (qs: string) => new Request(`https://x.test/api/v1/contacts${qs}`);

describe('parseListParams', () => {
  it('defaults limit and cursor', () => {
    expect(parseListParams(req(''))).toEqual({
      limit: DEFAULT_LIMIT,
      cursor: null,
    });
  });

  it('clamps limit to MAX_LIMIT and floors it', () => {
    expect(parseListParams(req('?limit=9999')).limit).toBe(MAX_LIMIT);
    expect(parseListParams(req('?limit=10.9')).limit).toBe(10);
  });

  it('falls back to default on non-positive / NaN limit', () => {
    expect(parseListParams(req('?limit=0')).limit).toBe(DEFAULT_LIMIT);
    expect(parseListParams(req('?limit=-5')).limit).toBe(DEFAULT_LIMIT);
    expect(parseListParams(req('?limit=abc')).limit).toBe(DEFAULT_LIMIT);
  });

  it('decodes a valid cursor and ignores a malformed one', () => {
    const c = encodeCursor({
      created_at: '2026-01-01T00:00:00Z',
      id: '11111111-1111-4111-8111-111111111111',
    });
    expect(parseListParams(req(`?cursor=${c}`)).cursor).toEqual({
      createdAt: '2026-01-01T00:00:00Z',
      id: '11111111-1111-4111-8111-111111111111',
    });
    expect(parseListParams(req('?cursor=@@notbase64@@')).cursor).toBeNull();
  });
});

describe('encode/decodeCursor round-trip', () => {
  it('round-trips a real (ISO timestamp, UUID) cursor', () => {
    const row = {
      created_at: '2026-06-30T12:00:00.123Z',
      id: 'abcdef01-2345-4678-8abc-def012345678',
    };
    expect(decodeCursor(encodeCursor(row))).toEqual({
      createdAt: '2026-06-30T12:00:00.123Z',
      id: 'abcdef01-2345-4678-8abc-def012345678',
    });
  });

  it('gera o MESMO cursor que Buffer#toString("base64url") — cursores já emitidos continuam valendo', () => {
    const row = {
      created_at: '2026-06-30T12:00:00.123Z',
      id: 'abcdef01-2345-4678-8abc-def012345678',
    };
    expect(encodeCursor(row)).toBe(
      Buffer.from(`${row.created_at}|${row.id}`, 'utf8').toString('base64url')
    );
  });

  describe('sem Buffer (navegador)', () => {
    // O widget do dashboard roda `queryActivity` no navegador, onde o
    // `Buffer` do bundler (polyfill `buffer@5`) não conhece 'base64url' —
    // `TypeError: Unknown encoding: base64url`. Aqui o `Buffer` some de vez:
    // se alguém trouxer a dependência de volta, estes testes quebram.
    afterEach(() => vi.unstubAllGlobals());

    it('encodeCursor e decodeCursor não dependem de Buffer', () => {
      const row = {
        created_at: '2026-06-30T12:00:00.123Z',
        id: 'abcdef01-2345-4678-8abc-def012345678',
      };
      const esperado = Buffer.from(`${row.created_at}|${row.id}`).toString(
        'base64url'
      );
      vi.stubGlobal('Buffer', undefined);

      const cursor = encodeCursor(row);
      expect(cursor).toBe(esperado);
      expect(decodeCursor(cursor)).toEqual({
        createdAt: row.created_at,
        id: row.id,
      });
    });

    it('decodeCursor devolve null (não lança) para base64 inválido', () => {
      vi.stubGlobal('Buffer', undefined);
      expect(decodeCursor('@@@!!!')).toBeNull();
    });
  });

  it('returns null for empty / separator-less input', () => {
    expect(decodeCursor(null)).toBeNull();
    expect(decodeCursor('')).toBeNull();
    expect(decodeCursor(Buffer.from('nosep').toString('base64url'))).toBeNull();
  });

  it('rejects a crafted cursor whose id is not a UUID (filter-injection guard)', () => {
    // A hand-built cursor trying to smuggle PostgREST filter syntax
    // through keysetFilter must be refused, not decoded.
    const evil = Buffer.from(
      '2026-01-01T00:00:00Z|x),or(account_id.neq.0',
      'utf8'
    ).toString('base64url');
    expect(decodeCursor(evil)).toBeNull();
  });

  it('rejects a cursor whose timestamp is not parseable', () => {
    const bad = Buffer.from(
      'not-a-date|11111111-1111-4111-8111-111111111111',
      'utf8'
    ).toString('base64url');
    expect(decodeCursor(bad)).toBeNull();
  });
});

describe('keysetFilter', () => {
  it('is null on the first page', () => {
    expect(keysetFilter(null)).toBeNull();
  });

  it('walks strictly past the cursor row (older, or same-ts smaller id)', () => {
    expect(keysetFilter({ createdAt: '2026-01-01T00:00:00Z', id: 'x' })).toBe(
      'created_at.lt.2026-01-01T00:00:00Z,and(created_at.eq.2026-01-01T00:00:00Z,id.lt.x)'
    );
  });
});

describe('buildPage', () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    created_at: `2026-01-0${i + 1}T00:00:00Z`,
    id: `id${i + 1}`,
  }));

  it('returns all rows and null cursor when not over-fetched', () => {
    const page = buildPage(rows.slice(0, 3), 5);
    expect(page.items).toHaveLength(3);
    expect(page.nextCursor).toBeNull();
  });

  it('trims to limit and emits a cursor for the last kept row', () => {
    const page = buildPage(rows, 5);
    expect(page.items).toHaveLength(5);
    expect(page.nextCursor).toBe(encodeCursor(rows[4]));
  });
});

describe('decodeCursor — strict timestamp (SPEC 090 F8)', () => {
  const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
  const ID = '0b1f2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

  it('rejects a timestamp that Date.parse accepts but carries filter syntax', () => {
    // V8 reads "(…)" as a comment, so Date.parse returns a valid time.
    const crafted = 'Jan 1 2020 (x,status.eq.active,id.gt.0)';
    expect(Number.isNaN(Date.parse(crafted))).toBe(false);
    expect(decodeCursor(b64(`${crafted}|${ID}`))).toBeNull();
  });

  it('still accepts the timestamps Postgres returns', () => {
    for (const ts of [
      '2026-12-03T22:33:12.123456+00:00',
      '2026-12-03T22:33:12+00:00',
      '2026-12-03T22:33:12.123Z',
      '2026-12-03 22:33:12.5-03:00',
    ]) {
      expect(decodeCursor(b64(`${ts}|${ID}`))).toEqual({
        createdAt: ts,
        id: ID,
      });
    }
  });
});
