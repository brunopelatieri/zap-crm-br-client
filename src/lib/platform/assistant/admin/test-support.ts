// Apoio só de teste: banco falso que grava cada operação e responde por uma
// função. Não é importado por código de produção.

import type { SupabaseClient } from '@supabase/supabase-js';

export interface RecordedOp {
  table: string;
  op: 'select' | 'insert' | 'upsert' | 'update' | 'delete';
  payload?: unknown;
  filters: [string, string, unknown][];
}

export type Responder = (op: RecordedOp) => {
  data?: unknown;
  error?: { code?: string; message?: string } | null;
};

export function makeFakeDb(responder: Responder = () => ({ data: null })) {
  const ops: RecordedOp[] = [];

  function from(table: string) {
    const op: RecordedOp = { table, op: 'select', filters: [] };
    const settle = () => {
      ops.push(op);
      const r = responder(op);
      return { data: r.data ?? null, error: r.error ?? null };
    };
    const chain: Record<string, unknown> = {};
    const self = () => chain;
    for (const name of [
      'select',
      'order',
      'limit',
      'range',
      'is',
      'not',
      'gte',
      'lt',
      'lte',
      'gt',
    ]) {
      chain[name] = (...args: unknown[]) => {
        if (name === 'select' && op.op === 'select') op.payload = undefined;
        if (['is', 'not', 'gte', 'lt', 'lte', 'gt'].includes(name)) {
          op.filters.push([String(args[0]), name, args[args.length - 1]]);
        }
        return chain;
      };
    }
    chain.eq = (k: string, v: unknown) => {
      op.filters.push([k, 'eq', v]);
      return chain;
    };
    chain.in = (k: string, v: unknown) => {
      op.filters.push([k, 'in', v]);
      return chain;
    };
    chain.insert = (payload: unknown) => {
      op.op = 'insert';
      op.payload = payload;
      return chain;
    };
    chain.upsert = (payload: unknown) => {
      op.op = 'upsert';
      op.payload = payload;
      return chain;
    };
    chain.update = (payload: unknown) => {
      op.op = 'update';
      op.payload = payload;
      return chain;
    };
    chain.delete = () => {
      op.op = 'delete';
      return chain;
    };
    chain.maybeSingle = () => Promise.resolve(settle());
    chain.single = () => Promise.resolve(settle());
    chain.then = (
      resolve: (v: unknown) => unknown,
      reject?: (e: unknown) => unknown
    ) => Promise.resolve(settle()).then(resolve, reject);
    void self;
    return chain;
  }

  return {
    db: { from } as unknown as SupabaseClient,
    ops,
    /** Operações de escrita, na ordem. */
    writes: () => ops.filter((o) => o.op !== 'select'),
    audits: () =>
      ops
        .filter((o) => o.table === 'platform_audit_log' && o.op === 'insert')
        .map(
          (o) =>
            o.payload as {
              actor: string;
              action: string;
              payload: Record<string, unknown>;
            }
        ),
  };
}
