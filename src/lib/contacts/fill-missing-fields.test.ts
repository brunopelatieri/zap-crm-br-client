import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createSupabaseMock,
  opArgs,
  type QueryOp,
} from '@/lib/audience/supabase-mock';

import {
  buildContactFill,
  missingFields,
  writeContactFills,
  type ContactFill,
} from './fill-missing-fields';

const ACCOUNT = 'acc-1';
const phone = '5511900000001';

describe('missingFields', () => {
  it('preenche o nome de quem está sem nome', () => {
    expect(missingFields({ phone, name: null }, { name: ' Ana ' })).toEqual({
      name: 'Ana',
    });
    expect(missingFields({ phone, name: '  ' }, { name: 'Ana' })).toEqual({
      name: 'Ana',
    });
  });

  it('nome igual ao próprio telefone conta como vazio, dos dois lados', () => {
    expect(missingFields({ phone, name: phone }, { name: 'Ana' })).toEqual({
      name: 'Ana',
    });
    expect(
      missingFields({ phone, name: null }, { name: '+55 11 90000-0001' })
    ).toEqual({});
  });

  it('nunca sobrescreve campo preenchido', () => {
    expect(
      missingFields(
        { phone, name: 'Ana', email: 'a@x.com', company: 'Acme' },
        { name: 'Bia', email: 'b@x.com', company: 'Outra' }
      )
    ).toEqual({});
  });

  it('ignora valor vazio da planilha', () => {
    expect(
      missingFields(
        { phone, name: null, email: null },
        { name: '  ', email: null }
      )
    ).toEqual({});
  });

  it('respeita a lista de campos pedida', () => {
    expect(
      missingFields({ phone }, { name: 'Ana', email: 'a@x.com' }, ['name'])
    ).toEqual({ name: 'Ana' });
  });
});

describe('buildContactFill', () => {
  it('fotografa o valor lido, imune à mutação posterior do contato', () => {
    const contact = { id: 'c-1', phone, name: phone, email: 'a@x.com' };
    const fill = buildContactFill(contact, { name: 'Ana', email: 'b@x.com' });
    Object.assign(contact, fill!.patch);

    expect(fill).toEqual({
      id: 'c-1',
      patch: { name: 'Ana' },
      previous: { name: phone },
    });
  });

  it('null quando não há o que preencher', () => {
    expect(
      buildContactFill({ id: 'c-1', phone, name: 'Ana' }, { name: 'Bia' })
    ).toBeNull();
  });
});

const nameFill = (id: string, previous: string | null = null): ContactFill => ({
  id,
  patch: { name: `Nome ${id}` },
  previous: { name: previous },
});

describe('writeContactFills — RPC', () => {
  it('manda lotes com a conta e conta quem mudou no intervalo', async () => {
    const calls: Record<string, unknown>[] = [];
    const mock = createSupabaseMock(
      () => undefined,
      (_fn, args) => {
        calls.push(args);
        return { data: (args.p_rows as unknown[]).length - 1 };
      }
    );
    const fills = Array.from({ length: 1001 }, (_, i) => nameFill(`c-${i}`));

    expect(await writeContactFills(mock.db, ACCOUNT, fills)).toEqual({
      written: 999,
      conflicted: 2,
      failed: 0,
    });
    expect(calls.map((c) => (c.p_rows as unknown[]).length)).toEqual([1000, 1]);
    expect(calls[1]).toEqual({ p_account_id: ACCOUNT, p_rows: [fills[1000]] });
    expect(mock.calls).toEqual([]);
  });

  it('conta a falha em vez de escondê-la', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mock = createSupabaseMock(
      () => undefined,
      () => ({ error: { code: '42501', message: 'boom' } })
    );

    expect(
      await writeContactFills(mock.db, ACCOUNT, [nameFill('c-1')])
    ).toEqual({ written: 0, conflicted: 0, failed: 1 });
    expect(mock.calls).toEqual([]);
    spy.mockRestore();
  });

  it('não vai ao banco sem preenchimentos', async () => {
    const rpc = vi.fn(() => ({ data: 0 }));
    const mock = createSupabaseMock(() => undefined, rpc);
    await writeContactFills(mock.db, ACCOUNT, []);
    expect(rpc).not.toHaveBeenCalled();
  });
});

/** Aplica a cadeia de `update` sobre uma tabela em memória. */
function applyUpdate(rows: Record<string, unknown>[], ops: QueryOp[]) {
  const matches = rows.filter((row) =>
    ops
      .filter((o) => o.fn === 'eq' || o.fn === 'is')
      .every((o) => (row[o.args[0] as string] ?? null) === o.args[1])
  );
  for (const row of matches) Object.assign(row, opArgs(ops, 'update')![0]);
  return { data: matches.map((row) => ({ id: row.id })) };
}

describe('writeContactFills — banco sem a migração 127', () => {
  const missing = () => ({ error: { code: 'PGRST202', message: 'no fn' } });
  let rows: Record<string, unknown>[];

  beforeEach(() => {
    rows = [
      { id: 'c-1', account_id: ACCOUNT, phone, name: null, email: null },
      { id: 'c-2', account_id: ACCOUNT, phone: '2', name: '2', email: null },
      { id: 'c-3', account_id: 'outra', phone: '3', name: null, email: null },
    ];
  });
  afterEach(() => vi.restoreAllMocks());

  const memoryMock = () =>
    createSupabaseMock((_table, ops) => applyUpdate(rows, ops), missing);

  it('só grava os campos do preenchimento, com update', async () => {
    const mock = memoryMock();
    const result = await writeContactFills(mock.db, ACCOUNT, [
      nameFill('c-1'),
      nameFill('c-2', '2'),
    ]);

    expect(result).toEqual({ written: 2, conflicted: 0, failed: 0 });
    expect(rows.map((r) => r.name)).toEqual(['Nome c-1', 'Nome c-2', null]);
    for (const { ops } of mock.callsFor('contacts')) {
      expect(ops.some((o) => o.fn === 'upsert' || o.fn === 'insert')).toBe(
        false
      );
      expect(Object.keys(opArgs(ops, 'update')![0] as object)).toEqual([
        'name',
      ]);
    }
  });

  it('não sobrescreve nome posto no intervalo, nem recria excluído, nem sai da conta', async () => {
    rows[0].name = 'Curado';
    const result = await writeContactFills(memoryMock().db, ACCOUNT, [
      nameFill('c-1'),
      nameFill('c-3'),
      nameFill('c-excluido'),
    ]);

    expect(result).toEqual({ written: 0, conflicted: 3, failed: 0 });
    expect(rows.map((r) => r.name)).toEqual(['Curado', '2', null]);
    expect(rows).toHaveLength(3);
  });

  it('um campo que mudou não impede o preenchimento dos outros', async () => {
    rows[0].name = 'Curado';
    const result = await writeContactFills(memoryMock().db, ACCOUNT, [
      {
        id: 'c-1',
        patch: { name: 'Ana', email: 'a@x.com' },
        previous: { name: null, email: null },
      },
    ]);

    expect(result).toEqual({ written: 1, conflicted: 0, failed: 0 });
    expect(rows[0]).toMatchObject({ name: 'Curado', email: 'a@x.com' });
  });

  it('grava todos com no máximo 10 updates simultâneos', async () => {
    let active = 0;
    let peak = 0;
    const seen = new Set<string>();
    const db = {
      rpc: async () => ({ data: null, ...missing() }),
      from: () => {
        let id = '';
        const chain = {
          update: () => chain,
          is: () => chain,
          eq: (column: string, value: string) => {
            if (column === 'id') id = value;
            return chain;
          },
          select: async () => {
            peak = Math.max(peak, ++active);
            await new Promise((resolve) => setTimeout(resolve, 1));
            active--;
            seen.add(id);
            return { data: [{ id }], error: null };
          },
        };
        return chain;
      },
    } as unknown as Parameters<typeof writeContactFills>[0];

    const fills = Array.from({ length: 35 }, (_, i) => nameFill(`c-${i}`));
    const result = await writeContactFills(db, ACCOUNT, fills);

    expect(result.written).toBe(35);
    expect(seen.size).toBe(35);
    expect(peak).toBe(10);
  });
});
