import { describe, expect, it, vi } from 'vitest';

import { createSupabaseMock, opArgs } from '@/lib/audience/supabase-mock';

import { missingFields, writeContactFills } from './fill-missing-fields';

const base = { account_id: 'acc-1', user_id: 'u-1', phone: '5511900000001' };

describe('missingFields', () => {
  it('preenche o nome de quem está sem nome', () => {
    expect(missingFields({ name: null }, { name: ' Ana ' })).toEqual({
      name: 'Ana',
    });
    expect(missingFields({ name: '  ' }, { name: 'Ana' })).toEqual({
      name: 'Ana',
    });
  });

  it('nunca sobrescreve campo preenchido', () => {
    expect(
      missingFields(
        { name: 'Ana', email: 'a@x.com', company: 'Acme' },
        { name: 'Bia', email: 'b@x.com', company: 'Outra' }
      )
    ).toEqual({});
  });

  it('ignora valor vazio da planilha', () => {
    expect(
      missingFields({ name: null, email: null }, { name: '  ', email: null })
    ).toEqual({});
  });

  it('respeita a lista de campos pedida', () => {
    expect(
      missingFields({}, { name: 'Ana', email: 'a@x.com' }, ['name'])
    ).toEqual({ name: 'Ana' });
  });
});

describe('writeContactFills', () => {
  it('agrupa por formato para não gravar NULL nas colunas ausentes', async () => {
    const mock = createSupabaseMock(() => undefined);

    const result = await writeContactFills(mock.db, [
      { contact: { id: 'c-1', ...base }, patch: { name: 'Ana' } },
      { contact: { id: 'c-2', ...base }, patch: { email: 'b@x.com' } },
      { contact: { id: 'c-3', ...base }, patch: { name: 'Caio' } },
      { contact: { id: 'c-4', ...base }, patch: {} },
    ]);

    expect(result).toEqual({ written: 3, failed: 0 });
    const chunks = mock
      .callsFor('contacts')
      .map((c) => opArgs(c.ops, 'upsert')![0]);
    expect(chunks).toEqual([
      [
        { id: 'c-1', ...base, name: 'Ana' },
        { id: 'c-3', ...base, name: 'Caio' },
      ],
      [{ id: 'c-2', ...base, email: 'b@x.com' }],
    ]);
  });

  it('conta a falha em vez de escondê-la', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mock = createSupabaseMock(() => ({ error: { message: 'boom' } }));

    const result = await writeContactFills(mock.db, [
      { contact: { id: 'c-1', ...base }, patch: { name: 'Ana' } },
    ]);

    expect(result).toEqual({ written: 0, failed: 1 });
    spy.mockRestore();
  });
});
