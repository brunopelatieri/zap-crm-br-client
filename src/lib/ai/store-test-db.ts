// Fake de SupabaseClient que GRAVA toda chamada (tabela, operação, filtros,
// linhas, RPC), para os testes de isolamento das KnowledgeStores (SPEC 091
// F1). Só para testes: não é importado por código de produção.
import type { SupabaseClient } from '@supabase/supabase-js';

export interface RecordedCall {
  table: string;
  op: 'select' | 'delete' | 'insert';
  filters: [string, unknown][];
  rows?: Record<string, unknown>[];
}

export interface RecordedRpc {
  name: string;
  args: Record<string, unknown>;
}

export interface StoreFakeState {
  calls: RecordedCall[];
  rpcs: RecordedRpc[];
  chunkCount: number;
  rpcRows: unknown[];
}

export function makeStoreDb(over: Partial<StoreFakeState> = {}) {
  const state: StoreFakeState = {
    calls: [],
    rpcs: [],
    chunkCount: 3,
    rpcRows: [],
    ...over,
  };

  function chain(call: RecordedCall, result: () => unknown) {
    const c = {
      eq(col: string, val: unknown) {
        call.filters.push([col, val]);
        return c;
      },
      then<T>(resolve: (v: unknown) => T) {
        return Promise.resolve(resolve(result()));
      },
    };
    return c;
  }

  const db = {
    from(table: string) {
      return {
        select() {
          const call: RecordedCall = { table, op: 'select', filters: [] };
          state.calls.push(call);
          return chain(call, () => ({ count: state.chunkCount, error: null }));
        },
        delete() {
          const call: RecordedCall = { table, op: 'delete', filters: [] };
          state.calls.push(call);
          return chain(call, () => ({ error: null }));
        },
        insert(rows: Record<string, unknown>[]) {
          state.calls.push({ table, op: 'insert', filters: [], rows });
          return Promise.resolve({ error: null });
        },
      };
    },
    rpc(name: string, args: Record<string, unknown>) {
      state.rpcs.push({ name, args });
      return Promise.resolve({ data: state.rpcRows, error: null });
    },
  };

  return { db: db as unknown as SupabaseClient, state };
}

/** Todas as tabelas e RPCs tocadas, para conferir que um escopo não vaza no outro. */
export function touched(state: StoreFakeState): string[] {
  return [...state.calls.map((c) => c.table), ...state.rpcs.map((r) => r.name)];
}
