import { describe, expect, it } from 'vitest';

import {
  aggregateUsage,
  parseUsageQuery,
  saoPauloDay,
  saoPauloMidnight,
} from './usage-service';

const NOW = new Date('2026-12-09T15:00:00Z'); // 12:00 em São Paulo

describe('fuso de São Paulo', () => {
  it('o dia vira às 03:00 UTC', () => {
    expect(saoPauloDay(new Date('2026-12-09T02:59:59Z'))).toBe('2026-12-08');
    expect(saoPauloDay(new Date('2026-12-09T03:00:00Z'))).toBe('2026-12-09');
    expect(saoPauloMidnight('2026-12-09').toISOString()).toBe(
      '2026-12-09T03:00:00.000Z'
    );
  });
});

describe('parseUsageQuery', () => {
  it('padrão 30; limites 1..90; lixo é 400', () => {
    expect(parseUsageQuery(new URLSearchParams())).toEqual({
      ok: true,
      data: { days: 30 },
    });
    expect(parseUsageQuery(new URLSearchParams('days=90'))).toMatchObject({
      ok: true,
    });
    for (const bad of ['0', '91', 'abc', '1.5']) {
      expect(parseUsageQuery(new URLSearchParams(`days=${bad}`))).toMatchObject(
        { ok: false, status: 400 }
      );
    }
  });
});

describe('aggregateUsage', () => {
  const rows = [
    // hoje (12:00 BRT)
    {
      account_id: 'A',
      prompt_tokens: 100,
      completion_tokens: 50,
      total_tokens: 150,
      cost_usd: '0.0010',
      created_at: '2026-12-09T14:00:00Z',
    },
    // hoje, sem custo informado
    {
      account_id: 'B',
      prompt_tokens: 10,
      completion_tokens: 5,
      total_tokens: 15,
      cost_usd: null,
      created_at: '2026-12-09T10:00:00Z',
    },
    // 02:00 UTC de 09/12 = ainda 08/12 em São Paulo
    {
      account_id: 'A',
      prompt_tokens: 200,
      completion_tokens: 100,
      total_tokens: 300,
      cost_usd: 0.002,
      created_at: '2026-12-09T02:00:00Z',
    },
    // mês passado: fora do mês e da janela de 7 dias
    {
      account_id: 'A',
      prompt_tokens: 1000,
      completion_tokens: 1000,
      total_tokens: 2000,
      cost_usd: 1,
      created_at: '2026-11-20T12:00:00Z',
    },
    // conta excluída
    {
      account_id: null,
      prompt_tokens: 1,
      completion_tokens: 1,
      total_tokens: 2,
      cost_usd: 0,
      created_at: '2026-12-05T12:00:00Z',
    },
  ];
  const report = aggregateUsage({
    rows,
    now: NOW,
    days: 7,
    budget: 1000,
    accountNames: new Map([['A', 'Conta A']]),
    truncated: false,
  });

  it('separa por dia no fuso de São Paulo', () => {
    expect(report.by_day.map((d) => [d.day, d.tokens])).toEqual([
      ['2026-12-09', 165],
      ['2026-12-08', 300],
      ['2026-12-05', 2],
    ]);
  });

  it('mês corrente é independente da janela e hoje mede contra o orçamento', () => {
    expect(report.month.month).toBe('2026-12');
    expect(report.month.tokens).toBe(165 + 300 + 2);
    expect(report.today).toEqual({
      day: '2026-12-09',
      tokens: 165,
      budget: 1000,
      percent_of_budget: 16.5,
    });
  });

  it('custo só soma o que o provedor informou e conta as linhas sem custo', () => {
    const today = report.by_day.find((d) => d.day === '2026-12-09')!;
    expect(today.turns).toBe(2);
    expect(today.cost_usd).toBe(0.001);
    expect(today.cost_known_turns).toBe(1);
  });

  it('por conta: nome, ordem por tokens e conta excluída com nome nulo', () => {
    expect(
      report.by_account.map((a) => [a.account_id, a.account_name])
    ).toEqual([
      ['A', 'Conta A'],
      ['B', null],
      [null, null],
    ]);
    expect(report.by_account[0].tokens).toBe(450);
  });

  it('linha fora da janela não entra em by_day/by_account', () => {
    expect(report.by_day.some((d) => d.day === '2026-11-20')).toBe(false);
  });

  it('orçamento 0 não divide por zero e repassa truncated', () => {
    const r = aggregateUsage({
      rows: [],
      now: NOW,
      days: 1,
      budget: 0,
      accountNames: new Map(),
      truncated: true,
    });
    expect(r.today.percent_of_budget).toBe(0);
    expect(r.truncated).toBe(true);
  });
});
