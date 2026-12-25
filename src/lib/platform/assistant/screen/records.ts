// ============================================================
// Apelidos de registro de UM turno (SPEC 093 E-12, §5.6).
//
// O modelo nunca vê nem escreve identificador. O diagnóstico, que leu a linha
// com a sessão da pessoa, pede um apelido (`b1`, `a2`, `f1`); o modelo o usa
// em `[[ACTION:open_record:b1]]`; o servidor o troca pelo registro. Apelido
// de outro turno, ou inventado, não resolve.
//
// Puro: sem banco, sem rede.
// ============================================================

import { isUuid } from '@/lib/api/uuid';

import type { ScreenContext, ScreenRoute } from './catalog';

/** Para onde cada tipo leva, e a letra do apelido. */
export const RECORD_KINDS = {
  broadcast: { prefix: 'b', route: '/broadcasts/[id]' },
  automation: { prefix: 'a', route: '/automations/[id]/edit' },
  automation_logs: { prefix: 'a', route: '/automations/[id]/logs' },
  flow: { prefix: 'f', route: '/flows/[id]' },
  flow_runs: { prefix: 'f', route: '/flows/[id]/runs' },
} as const satisfies Record<string, { prefix: string; route: ScreenRoute }>;
export type RecordKind = keyof typeof RECORD_KINDS;

export function isRecordKind(v: unknown): v is RecordKind {
  return typeof v === 'string' && Object.hasOwn(RECORD_KINDS, v);
}

/** O endereço do registro no painel. */
export function recordHref(kind: RecordKind, id: string): string {
  return RECORD_KINDS[kind].route.replace('[id]', id);
}

export interface RecordRef {
  kind: RecordKind;
  id: string;
}

export interface RecordRegistry {
  /**
   * O apelido do registro (o mesmo para o mesmo registro), ou `null` quando
   * não há o que abrir: id inválido ou a página em que a pessoa já está.
   */
  aliasFor(kind: RecordKind, id: string): string | null;
  resolve(alias: string): RecordRef | null;
}

export function createRecordRegistry(
  screen: ScreenContext | null = null
): RecordRegistry {
  const byAlias = new Map<string, RecordRef>();
  const byRecord = new Map<string, string>();
  const counters = new Map<string, number>();
  const openIds = new Set(Object.values(screen?.refs ?? {}));
  return {
    aliasFor(kind, rawId) {
      if (!isUuid(rawId)) return null;
      const id = rawId.toLowerCase();
      const { prefix, route } = RECORD_KINDS[kind];
      if (screen?.route === route && openIds.has(id)) return null;
      const key = `${kind}:${id}`;
      const had = byRecord.get(key);
      if (had) return had;
      const n = (counters.get(prefix) ?? 0) + 1;
      counters.set(prefix, n);
      const alias = `${prefix}${n}`;
      byRecord.set(key, alias);
      byAlias.set(alias, { kind, id });
      return alias;
    },
    resolve: (alias) => byAlias.get(alias) ?? null,
  };
}
