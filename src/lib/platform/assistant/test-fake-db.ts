import type { SupabaseClient } from '@supabase/supabase-js';

// ============================================================
// Test helper (not imported by production code): an in-memory Supabase
// client for the platform assistant tests. It APPLIES the filters the code
// uses (`eq`, `in`, `gte`, `gt`, `lt`, a simple `or`) to the seeded rows, so
// a test with two accounts and two users proves a query cannot reach the
// other tenant's rows (a mock that only records calls would pass code that
// forgot a filter). `select(…, { count, head })`, `order` and `limit` are
// honored; `delete().select()` returns what was deleted. `rpc` is answered
// by the test. Every query is recorded in `calls` (table + filters).
// ============================================================

export type Row = Record<string, unknown>;

type Filter =
  | { op: 'eq' | 'gte' | 'gt' | 'lt'; column: string; value: unknown }
  | { op: 'in'; column: string; value: unknown[] }
  | { op: 'or'; value: string };

export interface FakeCall {
  table: string;
  filters: Filter[];
  op: 'select' | 'insert' | 'delete' | 'update';
}

type RpcHandler = (args: Record<string, unknown>) => {
  data: unknown;
  error: { message: string; code?: string } | null;
};

function cmp(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a ?? '').localeCompare(String(b ?? ''));
}

function test(row: Row, f: Filter): boolean {
  switch (f.op) {
    case 'eq':
      return row[f.column] === f.value;
    case 'in':
      return f.value.includes(row[f.column]);
    case 'gte':
      return row[f.column] != null && cmp(row[f.column], f.value) >= 0;
    case 'gt':
      return row[f.column] != null && cmp(row[f.column], f.value) > 0;
    case 'lt':
      return row[f.column] != null && cmp(row[f.column], f.value) < 0;
    case 'or':
      return f.value.split(',').some((part) => {
        const [column, op, ...rest] = part.split('.');
        const value = rest.join('.');
        const v = /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
        return test(row, { op: op as 'eq' | 'gt', column, value: v });
      });
  }
}

export function assistantFakeDb(
  seed: Record<string, Row[]>,
  opts: { rpc?: Record<string, RpcHandler>; failOn?: string[] } = {}
): {
  db: SupabaseClient;
  calls: FakeCall[];
  rpcCalls: { name: string; args: Record<string, unknown> }[];
  tables: Record<string, Row[]>;
} {
  const calls: FakeCall[] = [];
  const rpcCalls: { name: string; args: Record<string, unknown> }[] = [];
  let seq = 0;

  const from = (table: string) => {
    const call: FakeCall = { table, filters: [], op: 'select' };
    calls.push(call);
    let limit = Infinity;
    let head = false;
    let count = false;
    const orders: { column: string; ascending: boolean }[] = [];
    let values: unknown;

    const run = () => {
      if (opts.failOn?.includes(table)) {
        return {
          data: null,
          error: { message: `boom on ${table}` },
          count: null,
        };
      }
      if (!seed[table]) seed[table] = [];
      const store = seed[table];
      if (call.op === 'insert') {
        const rows = (Array.isArray(values) ? values : [values]) as Row[];
        const out = rows.map((r) => ({ id: `gen-${++seq}`, ...r }));
        store.push(...out);
        return { data: out, error: null, count: null };
      }
      const hit = store.filter((r) => call.filters.every((f) => test(r, f)));
      if (call.op === 'delete') {
        seed[table] = store.filter((r) => !hit.includes(r));
        return { data: hit, error: null, count: null };
      }
      if (call.op === 'update') {
        for (const r of hit) Object.assign(r, values as Row);
        return { data: hit, error: null, count: null };
      }
      let rows = [...hit];
      for (const o of [...orders].reverse()) {
        rows.sort((a, b) =>
          o.ascending
            ? cmp(a[o.column], b[o.column])
            : cmp(b[o.column], a[o.column])
        );
      }
      rows = rows.slice(0, limit);
      return {
        data: head ? null : rows,
        error: null,
        count: count ? hit.length : null,
      };
    };

    const chain = {
      select: (_cols?: string, o?: { count?: string; head?: boolean }) => {
        if (o?.count) count = true;
        if (o?.head) head = true;
        return chain;
      },
      insert: (v: unknown) => {
        call.op = 'insert';
        values = v;
        return chain;
      },
      update: (v: unknown) => {
        call.op = 'update';
        values = v;
        return chain;
      },
      delete: () => {
        call.op = 'delete';
        return chain;
      },
      eq: (column: string, value: unknown) => {
        call.filters.push({ op: 'eq', column, value });
        return chain;
      },
      in: (column: string, value: unknown[]) => {
        call.filters.push({ op: 'in', column, value });
        return chain;
      },
      gte: (column: string, value: unknown) => {
        call.filters.push({ op: 'gte', column, value });
        return chain;
      },
      gt: (column: string, value: unknown) => {
        call.filters.push({ op: 'gt', column, value });
        return chain;
      },
      lt: (column: string, value: unknown) => {
        call.filters.push({ op: 'lt', column, value });
        return chain;
      },
      or: (value: string) => {
        call.filters.push({ op: 'or', value });
        return chain;
      },
      order: (column: string, o?: { ascending?: boolean }) => {
        orders.push({ column, ascending: o?.ascending !== false });
        return chain;
      },
      limit: (n: number) => {
        limit = n;
        return chain;
      },
      maybeSingle: () => {
        const r = run();
        if (r.error) return Promise.resolve(r);
        const data = r.data as Row[];
        return Promise.resolve({ data: data[0] ?? null, error: null });
      },
      then: (
        resolve: (v: unknown) => unknown,
        reject?: (e: unknown) => unknown
      ) => Promise.resolve(run()).then(resolve, reject),
    };
    return chain;
  };

  const rpc = (name: string, args: Record<string, unknown>) => {
    rpcCalls.push({ name, args });
    const handler = opts.rpc?.[name];
    return Promise.resolve(
      handler
        ? handler(args)
        : { data: null, error: { message: `no rpc ${name}` } }
    );
  };

  return {
    db: { from, rpc } as unknown as SupabaseClient,
    calls,
    rpcCalls,
    tables: seed,
  };
}

/** Um cliente que reprova o teste se for tocado (prova de "não usa o admin"). */
export function explodingDb(label = 'this client'): SupabaseClient {
  return new Proxy(
    {},
    {
      get() {
        throw new Error(`${label} must not be touched`);
      },
    }
  ) as SupabaseClient;
}
