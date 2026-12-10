/**
 * Banco falso para os testes da SPEC 091 F4a (só testes; o sufixo
 * `.test-helper.ts` fica fora do `include` do Vitest e nunca entra no
 * bundle, porque nada de `src/app` o importa).
 *
 * Toda chamada de encadeamento devolve o mesmo objeto; o desfecho vem de
 * `results['<tabela>.<verbo>']` (verbo: select | insert | update), tanto
 * nos terminais (`maybeSingle`, `single`) quanto no `await` direto da
 * consulta. Registra cada operação com o payload e os filtros.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export interface FakeOp {
  table: string;
  verb: 'select' | 'insert' | 'update';
  payload?: unknown;
  filters: [string, ...unknown[]][];
}

export type FakeResult = { data?: unknown; error?: unknown; count?: number };

export function makeFakeDb(
  results: Record<string, FakeResult | ((op: FakeOp) => FakeResult)> = {}
) {
  const ops: FakeOp[] = [];

  function builder(table: string) {
    const op: FakeOp = { table, verb: 'select', filters: [] };
    ops.push(op);
    const settle = () => {
      const r = results[`${table}.${op.verb}`];
      const value = typeof r === 'function' ? r(op) : r;
      return { data: null, error: null, ...(value ?? {}) };
    };
    const chain: Record<string, unknown> = {};
    const passthrough = (name: string) =>
      (chain[name] = (...args: unknown[]) => {
        op.filters.push([name, ...args]);
        return chain;
      });
    for (const name of [
      'select',
      'eq',
      'is',
      'not',
      'in',
      'or',
      'order',
      'limit',
      'range',
      'ilike',
      'lt',
      'lte',
      'gte',
    ]) {
      passthrough(name);
    }
    chain.insert = (payload: unknown) => {
      op.verb = 'insert';
      op.payload = payload;
      return chain;
    };
    chain.update = (payload: unknown) => {
      op.verb = 'update';
      op.payload = payload;
      return chain;
    };
    chain.maybeSingle = () => Promise.resolve(settle());
    chain.single = () => Promise.resolve(settle());
    chain.then = (
      resolve: (v: unknown) => unknown,
      reject?: (e: unknown) => unknown
    ) => Promise.resolve(settle()).then(resolve, reject);
    return chain;
  }

  return {
    client: { from: (t: string) => builder(t) } as unknown as SupabaseClient,
    ops,
    inserts: (table: string) =>
      ops
        .filter((o) => o.table === table && o.verb === 'insert')
        .map((o) => o.payload as Record<string, unknown>),
    updates: (table: string) =>
      ops
        .filter((o) => o.table === table && o.verb === 'update')
        .map((o) => o.payload as Record<string, unknown>),
  };
}
