import { describe, expect, it } from 'vitest';

import { parseAccountListQuery } from './account-list-query';

const parse = (qs: string) => parseAccountListQuery(new URLSearchParams(qs));

describe('parseAccountListQuery', () => {
  it('sem filtros: página 1, 25 por página, nada mais', () => {
    expect(parse('')).toEqual({
      ok: true,
      filters: {
        q: undefined,
        planCode: undefined,
        status: undefined,
        blocked: undefined,
        expiringInDays: undefined,
        expired: false,
        overage: false,
        page: 1,
        pageSize: 25,
      },
    });
  });

  it('status fora da lista → erro com o texto do console', () => {
    expect(parse('status=deleted')).toEqual({
      ok: false,
      error: 'Invalid status',
    });
  });

  it('lê todos os filtros', () => {
    const res = parse(
      'q=loja&plan=pro&status=past_due&blocked=true&expiringInDays=7&expired=true&overage=true&page=3&pageSize=50'
    );
    expect(res).toEqual({
      ok: true,
      filters: {
        q: 'loja',
        planCode: 'pro',
        status: 'past_due',
        blocked: true,
        expiringInDays: 7,
        expired: true,
        overage: true,
        page: 3,
        pageSize: 50,
      },
    });
  });

  it('blocked=false é filtro; outro valor é ignorado', () => {
    expect(parse('blocked=false').ok && parse('blocked=false')).toMatchObject({
      filters: { blocked: false },
    });
    expect(parse('blocked=talvez')).toMatchObject({
      filters: { blocked: undefined },
    });
  });

  it('page e pageSize inválidos voltam ao padrão; pageSize no máximo 100', () => {
    expect(parse('page=0&pageSize=-5')).toMatchObject({
      filters: { page: 1, pageSize: 25 },
    });
    expect(parse('page=abc&pageSize=1000')).toMatchObject({
      filters: { page: 1, pageSize: 100 },
    });
  });
});
