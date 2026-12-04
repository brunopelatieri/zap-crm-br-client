import type { Row } from '@/lib/ai/tools/test-fake-db';

// ============================================================
// Test helper (não é importado por código de produção): as duas RPCs da
// migração 114 sobre as tabelas do `fakeDb`, com a MESMA semântica do SQL
// (conferida num Postgres descartável e no `verify-114`):
//
//   * pai lido NA CONTA, senão 42501 (inexistente ou de outra conta);
//   * fluxo: status (e `updated_at`, se vier) diferente do lido → 55000;
//   * automação (Q-24): `is_active` (e `updated_at`, se vier) diferente do
//     lido → 55000; ids repetidos ou de passo de outra automação → 22023;
//   * esperas pendentes (Q-24): ao trocar os passos, cada uma vai para o
//     `wait` do mesmo caminho estrutural na versão nova, ou é cancelada
//     (`failed`, log com o motivo); devolve `{ waits_moved, waits_cancelled }`;
//   * tudo ou nada: a mudança é montada em cópias e só entra no fim; uma
//     falha (`fail`) não muda nenhuma tabela;
//   * gatilho da 075: canal preenchido → NULL desliga o recurso, e a RPC o
//     religa se ele devia seguir ligado;
//   * `updated_at` do fluxo e da automação sobe a cada gravação.
//
// Uso: `const s = seed(); fake = fakeDb(s, { rpc: replaceRpcs(s) })`. As
// funções leem `tables[...]` a cada chamada (o `fakeDb` troca o array no
// DELETE).
// ============================================================

type Tables = Record<string, Row[]>;
type RpcError = { code: string; message: string };
type RpcResult = { data: unknown; error: RpcError | null };

const AUTOMATION_FIELDS = [
  'name',
  'description',
  'trigger_type',
  'trigger_config',
  'is_active',
  'channel_id',
] as const;

const FLOW_FIELDS = [
  'name',
  'description',
  'trigger_type',
  'trigger_config',
  'entry_node_id',
  'fallback_policy',
  'channel_id',
] as const;

let clock = Date.parse('2026-12-04T12:00:00.000Z');
/** `updated_at` novo e sempre maior que o anterior. */
export function nextTimestamp(): string {
  clock += 1000;
  return new Date(clock).toISOString();
}

/** Motivo gravado no log da execução cancelada (o mesmo texto da 114). */
export const WAIT_CANCELLED_MESSAGE =
  'automation_steps_changed: the wait this run was parked at no longer exists after the steps were edited; the run was cancelled';

/**
 * Caminho estrutural de cada passo (`r:<pos>`, depois `<ramo>:<pos>` em
 * cada condição, separados por `/`), como o `WITH RECURSIVE` da 114.
 */
function stepPaths(steps: Row[]): Map<string, string> {
  const paths = new Map<string, string>();
  let frontier = steps.filter((s) => !s.parent_step_id);
  for (const s of frontier) paths.set(s.id as string, `r:${s.position}`);
  for (let depth = 1; depth < 64 && frontier.length > 0; depth++) {
    const next: Row[] = [];
    for (const parent of frontier) {
      for (const c of steps.filter((s) => s.parent_step_id === parent.id)) {
        paths.set(
          c.id as string,
          `${paths.get(parent.id as string)}/${c.branch ?? 'yes'}:${c.position}`
        );
        next.push(c);
      }
    }
    frontier = next;
  }
  return paths;
}

const fail = (code: string, message: string): RpcResult => ({
  data: null,
  error: { code, message },
});

export interface ReplaceRpcOptions {
  /** Erro a devolver DEPOIS das guardas (simula falha no meio da troca:
   *  restrição da tabela, conexão). Nada muda. */
  failWith?: Partial<
    Record<
      'automation_steps_replace_for_account' | 'flow_nodes_replace_for_account',
      RpcError
    >
  >;
}

function applyPatch(
  target: Row,
  patch: Record<string, unknown>,
  fields: readonly string[]
): void {
  for (const k of fields) {
    if (k in patch) {
      target[k] = k === 'channel_id' ? (patch[k] as string) || null : patch[k];
    }
  }
}

export function replaceRpcs(
  tables: Tables,
  opts: ReplaceRpcOptions = {}
): Record<string, (args: Record<string, unknown>) => RpcResult> {
  return {
    automation_steps_replace_for_account(args) {
      const account = args.p_account as string;
      const id = args.p_automation as string;
      const steps = args.p_steps as Row[] | null;
      const patch = (args.p_patch ?? {}) as Record<string, unknown>;
      const expectedActive = args.p_expected_active as boolean | null;
      const expectedUpdatedAt = args.p_expected_updated_at as string | null;

      if ('is_active' in patch && typeof patch.is_active !== 'boolean') {
        return fail('22023', 'is_active must be a boolean');
      }
      const current = (tables.automations ?? []).find(
        (r) => r.id === id && r.account_id === account
      );
      if (!current) {
        return fail('42501', 'Automation not found or not accessible');
      }
      if (
        (expectedActive != null && current.is_active !== expectedActive) ||
        (expectedUpdatedAt != null &&
          (current.updated_at ?? null) !== expectedUpdatedAt)
      ) {
        return fail(
          '55000',
          'Automation changed since it was read; read it again'
        );
      }
      if (steps) {
        const ids = new Set(steps.map((s) => s.id));
        if (steps.some((s) => !s.id)) {
          return fail('22023', 'every step must be an object with an id');
        }
        if (ids.size !== steps.length) {
          return fail('22023', 'step ids must be unique');
        }
        if (
          (tables.automation_steps ?? []).some(
            (s) => ids.has(s.id) && s.automation_id !== id
          )
        ) {
          return fail(
            '22023',
            'step ids must be new or belong to this automation'
          );
        }
        if (steps.some((s) => s.parent_step_id && !ids.has(s.parent_step_id))) {
          return fail(
            '22023',
            'parent_step_id must reference a step of the same list'
          );
        }
      }
      const injected = opts.failWith?.automation_steps_replace_for_account;
      if (injected) return { data: null, error: injected };

      // Monta tudo antes de tocar nas tabelas (tudo ou nada).
      const next: Row = { ...current };
      applyPatch(next, patch, AUTOMATION_FIELDS);
      const clearedChannel =
        'channel_id' in patch &&
        next.channel_id === null &&
        current.channel_id != null;
      if (clearedChannel) {
        // Gatilho da 075 desliga; a RPC religa se devia seguir ligada.
        const willBeActive =
          'is_active' in patch ? patch.is_active : current.is_active;
        next.is_active = !!willBeActive;
      }
      next.updated_at = nextTimestamp();

      Object.assign(current, next);
      let waitsMoved = 0;
      let waitsCancelled = 0;
      if (steps) {
        const oldSteps = (tables.automation_steps ?? []).filter(
          (s) => s.automation_id === id
        );
        const newSteps: Row[] = steps.map((s) => ({ ...s, automation_id: id }));
        tables.automation_steps = [
          ...(tables.automation_steps ?? []).filter(
            (s) => s.automation_id !== id
          ),
          ...newSteps,
        ];

        // Q-24: realoca cada espera pendente para o `wait` do mesmo caminho.
        const oldPaths = stepPaths(oldSteps);
        const newPaths = stepPaths(newSteps);
        for (const pe of tables.automation_pending_executions ?? []) {
          if (pe.automation_id !== id || pe.status !== 'pending') continue;
          const pos = (pe.next_step_position as number) - 1;
          let path: string | null = null;
          if (!pe.parent_step_id && !pe.branch) path = `r:${pos}`;
          else if (
            pe.parent_step_id &&
            oldPaths.has(pe.parent_step_id as string)
          )
            path = `${oldPaths.get(pe.parent_step_id as string)}/${pe.branch ?? 'yes'}:${pos}`;
          const targets = path
            ? newSteps.filter(
                (s) =>
                  s.step_type === 'wait' &&
                  newPaths.get(s.id as string) === path
              )
            : [];
          if (targets.length === 1) {
            const t = targets[0];
            pe.parent_step_id = t.parent_step_id ?? null;
            pe.branch = t.parent_step_id ? (t.branch ?? 'yes') : null;
            pe.next_step_position = (t.position as number) + 1;
            waitsMoved++;
          } else {
            pe.status = 'failed';
            waitsCancelled++;
            const log = (tables.automation_logs ?? []).find(
              (l) => l.id === pe.log_id && l.automation_id === id
            );
            if (log) {
              log.status = 'failed';
              log.error_message = WAIT_CANCELLED_MESSAGE;
            }
          }
        }
      }
      return {
        data: { waits_moved: waitsMoved, waits_cancelled: waitsCancelled },
        error: null,
      };
    },

    flow_nodes_replace_for_account(args) {
      const account = args.p_account as string;
      const id = args.p_flow as string;
      const expectedStatus = args.p_expected_status as string;
      const expectedUpdatedAt = args.p_expected_updated_at as string | null;
      const nodes = args.p_nodes as Row[] | null;
      const patch = (args.p_patch ?? {}) as Record<string, unknown>;

      if (!['draft', 'active', 'archived'].includes(expectedStatus)) {
        return fail(
          '22023',
          'p_expected_status must be draft, active or archived'
        );
      }
      const current = (tables.flows ?? []).find(
        (r) => r.id === id && r.account_id === account
      );
      if (!current) return fail('42501', 'Flow not found or not accessible');
      if (
        current.status !== expectedStatus ||
        (expectedUpdatedAt != null && current.updated_at !== expectedUpdatedAt)
      ) {
        return fail('55000', 'Flow changed since it was read; read it again');
      }
      const injected = opts.failWith?.flow_nodes_replace_for_account;
      if (injected) return { data: null, error: injected };

      const next: Row = { ...current };
      applyPatch(next, patch, FLOW_FIELDS);
      // Gatilho da 075 rebaixa para draft; a RPC devolve a active (um PUT
      // não muda status). Resultado: o status fica o mesmo.
      next.updated_at = nextTimestamp();

      Object.assign(current, next);
      if (nodes) {
        tables.flow_nodes = [
          ...(tables.flow_nodes ?? []).filter((n) => n.flow_id !== id),
          ...nodes.map((n, i) => ({
            id: `${id}-node-${i}-${clock}`,
            flow_id: id,
            created_at: next.updated_at,
            position_x: 0,
            position_y: 0,
            ...n,
          })),
        ];
      }
      return { data: null, error: null };
    },
  };
}
