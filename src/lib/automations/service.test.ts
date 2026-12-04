import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

// SPEC 090 F5: o serviço de automações contra um banco em memória com
// DUAS contas e o cliente service_role da API (sem RLS). Os `.eq()` são
// aplicados de verdade: um serviço que esquecesse `account_id` acharia ou
// alteraria a automação da outra conta, e o teste veria.

const recordActivity = vi.fn<(...args: unknown[]) => Promise<void>>(
  async () => {}
);
vi.mock('@/lib/activity/record', () => ({
  recordActivity: (...args: unknown[]) => recordActivity(...args),
}));

// `fakeDb` não tem `.neq()`; a capacidade dos canais não é o assunto aqui.
vi.mock('@/lib/channels/account-channel-types', () => ({
  loadAccountChannelTypes: vi.fn(async () => ['whatsapp_cloud']),
}));

import { fakeDb, untouchableDb, type Row } from '@/lib/ai/tools/test-fake-db';
import {
  replaceRpcs,
  WAIT_CANCELLED_MESSAGE,
  type ReplaceRpcOptions,
} from '@/lib/service/test-replace-rpcs';
import { AUTOMATION_CHANGED_MESSAGE } from '@/lib/service/replace-rpc';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

import {
  CREATE_ACTIVATION_MESSAGE,
  createAutomation,
  deleteAutomation,
  duplicateAutomation,
  getAutomation,
  listAutomations,
  setAutomationActive,
  updateAutomation,
} from './service';

const A = 'acct-a';
const B = 'acct-b';

function seed(): Record<string, Row[]> {
  return {
    automations: [
      {
        id: 'auto-a',
        account_id: A,
        user_id: 'owner-a',
        name: 'Da A',
        description: 'desc',
        is_active: false,
        trigger_type: 'new_message_received',
        trigger_config: {},
        channel_id: null,
      },
      {
        id: 'auto-a-on',
        account_id: A,
        user_id: 'owner-a',
        name: 'Ativa',
        is_active: true,
        trigger_type: 'new_message_received',
        trigger_config: {},
        channel_id: 'ch-a',
      },
      {
        id: 'auto-b',
        account_id: B,
        user_id: 'owner-b',
        name: 'Da B',
        is_active: false,
        trigger_type: 'new_message_received',
        trigger_config: {},
        channel_id: null,
      },
    ],
    automation_steps: [
      {
        id: 'st-1',
        automation_id: 'auto-a',
        parent_step_id: null,
        branch: null,
        step_type: 'send_message',
        step_config: { text: 'oi' },
        position: 0,
      },
      {
        id: 'st-on',
        automation_id: 'auto-a-on',
        parent_step_id: null,
        branch: null,
        step_type: 'send_message',
        step_config: { text: 'oi' },
        position: 0,
      },
      {
        id: 'st-b',
        automation_id: 'auto-b',
        parent_step_id: null,
        branch: null,
        step_type: 'send_message',
        step_config: { text: 'b' },
        position: 0,
      },
    ],
    channels: [
      {
        id: 'ch-a',
        account_id: A,
        type: 'whatsapp_cloud',
        status: 'connected',
      },
      {
        id: 'ch-b',
        account_id: B,
        type: 'whatsapp_cloud',
        status: 'connected',
      },
    ],
  };
}

let fake: ReturnType<typeof fakeDb>;

/** Banco em memória com as RPCs da 114 (Q-12) simuladas sobre ele. */
function useDb(
  opts: Parameters<typeof fakeDb>[1] = {},
  rpcOpts: ReplaceRpcOptions = {}
) {
  const s = seed();
  fake = fakeDb(s, {
    ...opts,
    rpc: { ...replaceRpcs(s, rpcOpts), ...opts.rpc },
  });
}

const rpcCallsTo = (name: string) =>
  fake.rpcCalls.filter((c) => c.name === name);
const STEPS_RPC = 'automation_steps_replace_for_account';

function apiCtx(db: SupabaseClient, dryRun = false): ServiceCtx {
  return {
    db,
    accountId: A,
    actor: {
      kind: 'api',
      apiKeyId: 'key-1',
      apiKeyName: 'Integração',
      auditUserId: 'owner-a',
    },
    dryRun,
  };
}

const userCtx = (db: SupabaseClient): ServiceCtx => ({
  db,
  accountId: A,
  actor: { kind: 'user', userId: 'user-1', role: 'agent' },
});

async function expectServiceError(
  p: Promise<unknown>,
  code: string,
  status: number
): Promise<ServiceError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(ServiceError);
  expect((err as ServiceError).code).toBe(code);
  expect((err as ServiceError).status).toBe(status);
  return err as ServiceError;
}

const automation = (id: string) =>
  fake.tables.automations.find((r) => r.id === id);

beforeEach(() => {
  useDb();
  recordActivity.mockClear();
});

describe('listAutomations / getAutomation', () => {
  it('lista só a conta do ctx', async () => {
    const rows = await listAutomations(apiCtx(fake.db));
    expect(rows.map((r) => r.id).sort()).toEqual(['auto-a', 'auto-a-on']);
  });

  it('lê a automação com a árvore de passos', async () => {
    const detail = await getAutomation(apiCtx(fake.db), { id: 'auto-a' });
    expect(detail.automation.id).toBe('auto-a');
    expect(detail.steps).toHaveLength(1);
  });

  it('automação de outra conta → 404 not_found, sem ler passos', async () => {
    await expectServiceError(
      getAutomation(apiCtx(fake.db), { id: 'auto-b' }),
      'not_found',
      404
    );
    expect(fake.calls.some((c) => c.table === 'automation_steps')).toBe(false);
  });

  it('id que não é uuid (22P02) → 404, não 500', async () => {
    const db = {
      from: () => {
        const chain: Record<string, unknown> = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: async () => ({
            data: null,
            error: { code: '22P02', message: 'invalid input syntax' },
          }),
        };
        return chain;
      },
    } as unknown as SupabaseClient;
    await expectServiceError(
      getAutomation(apiCtx(db), { id: 'xyz' }),
      'not_found',
      404
    );
  });

  it('falha de leitura → 500 internal com mensagem genérica', async () => {
    const failing = fakeDb(seed(), { failOn: ['automations'] });
    const err = await expectServiceError(
      listAutomations(apiCtx(failing.db)),
      'internal',
      500
    );
    expect(err.message).toBe('Internal server error');
  });
});

describe('createAutomation', () => {
  it('pela API: autor = dono da conta, atividade com o ator api', async () => {
    const out = await createAutomation(apiCtx(fake.db), {
      name: 'Nova',
      trigger_type: 'new_message_received',
      steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
    });
    expect(out.dryRun).toBe(false);
    const row = out.dryRun ? null : out.value;
    expect(row).toMatchObject({
      account_id: A,
      user_id: 'owner-a',
      is_active: false,
      channel_id: null,
    });
    expect(
      fake.tables.automation_steps.filter((s) => s.automation_id === row!.id)
    ).toHaveLength(1);
    expect(recordActivity).toHaveBeenCalledWith(
      fake.db,
      expect.objectContaining({
        accountId: A,
        action: 'automation.created',
        actor: { kind: 'api', keyId: 'key-1', keyName: 'Integração' },
      })
    );
  });

  it('dry run de rascunho: devolve o que gravaria e não toca no banco', async () => {
    const out = await createAutomation(apiCtx(untouchableDb(), true), {
      name: 'Prévia',
      trigger_type: 'new_message_received',
      steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
    });
    expect(out).toEqual({
      dryRun: true,
      wouldWrite: {
        automation: expect.objectContaining({
          name: 'Prévia',
          account_id: A,
          is_active: false,
        }),
        steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
      },
    });
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('ativa e inválida → validation_failed 422 com issues, nada gravado', async () => {
    const err = await expectServiceError(
      createAutomation(apiCtx(fake.db), {
        name: 'Quebrada',
        trigger_type: 'new_message_received',
        is_active: true,
        steps: [],
      }),
      'validation_failed',
      422
    );
    expect(err.message).toBe(CREATE_ACTIVATION_MESSAGE);
    expect(err.details?.issues).toEqual([
      expect.objectContaining({ path: 'steps' }),
    ]);
    expect(fake.writes).toHaveLength(0);
  });

  it('canal de outra conta → 400 channel_not_in_account, nada gravado', async () => {
    await expectServiceError(
      createAutomation(apiCtx(fake.db), {
        name: 'X',
        trigger_type: 'new_message_received',
        channel_id: 'ch-b',
      }),
      'channel_not_in_account',
      400
    );
    expect(fake.writes).toHaveLength(0);
  });

  it('sem nome → bad_request 400', async () => {
    await expectServiceError(
      createAutomation(apiCtx(fake.db), { trigger_type: 'tag_added' }),
      'bad_request',
      400
    );
  });

  it('quota do banco no insert → quota_exceeded 403 com details', async () => {
    const db = {
      from: () => {
        const chain: Record<string, unknown> = {
          insert: () => chain,
          select: () => chain,
          single: async () => ({
            data: null,
            error: { message: 'QUOTA_EXCEEDED:automations:5:5' },
          }),
        };
        return chain;
      },
    } as unknown as SupabaseClient;
    const err = await expectServiceError(
      createAutomation(apiCtx(db), {
        name: 'X',
        trigger_type: 'new_message_received',
      }),
      'quota_exceeded',
      403
    );
    expect(err.details).toMatchObject({
      metric: 'automations',
      used: 5,
      limit: 5,
    });
  });
});

describe('updateAutomation', () => {
  it('automação de outra conta → 404, nada gravado', async () => {
    await expectServiceError(
      updateAutomation(apiCtx(fake.db), {
        id: 'auto-b',
        patch: { name: 'invadida' },
      }),
      'not_found',
      404
    );
    expect(fake.writes).toHaveLength(0);
    expect(fake.rpcCalls).toHaveLength(0);
    expect(automation('auto-b')?.name).toBe('Da B');
  });

  it('grava pela RPC com a conta do ctx; só campos permitidos', async () => {
    const out = await updateAutomation(userCtx(fake.db), {
      id: 'auto-a',
      patch: { name: 'Renomeada', account_id: B, user_id: 'x' },
    });
    expect(out).toEqual({
      dryRun: false,
      value: { id: 'auto-a', fields: ['name'], steps_replaced: false },
    });
    expect(rpcCallsTo(STEPS_RPC)).toEqual([
      {
        name: STEPS_RPC,
        args: {
          p_account: A,
          p_automation: 'auto-a',
          p_steps: null,
          p_patch: { name: 'Renomeada' },
          // Rascunho: nada foi validado, só o is_active lido é conferido.
          p_expected_active: false,
          p_expected_updated_at: null,
        },
      },
    ]);
    // Nada escrito direto nas tabelas: tudo passa pela transação da RPC.
    expect(fake.writes).toHaveLength(0);
    expect(automation('auto-a')).toMatchObject({
      name: 'Renomeada',
      account_id: A,
    });
  });

  it('dry run: valida, devolve a prévia e não grava nem registra', async () => {
    const out = await updateAutomation(apiCtx(fake.db, true), {
      id: 'auto-a',
      patch: { name: 'Prévia', steps: [] },
    });
    expect(out).toEqual({
      dryRun: true,
      wouldWrite: {
        id: 'auto-a',
        update: { name: 'Prévia' },
        steps: [],
        will_be_active: false,
      },
    });
    expect(fake.writes).toHaveLength(0);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('dry run de edição que quebra uma ativa → validation_failed', async () => {
    await expectServiceError(
      updateAutomation(apiCtx(fake.db, true), {
        id: 'auto-a-on',
        patch: { steps: [] },
      }),
      'validation_failed',
      422
    );
    expect(fake.writes).toHaveLength(0);
  });

  it('voltar para todos os canais numa ativa: canal normalizado para null na RPC, que a mantém ativa', async () => {
    await updateAutomation(userCtx(fake.db), {
      id: 'auto-a-on',
      patch: { channel_id: '' },
    });
    // Uma chamada só: a reativação depois do gatilho da 075 é da RPC, na
    // mesma transação (antes, um segundo UPDATE com trava otimista).
    expect(rpcCallsTo(STEPS_RPC)).toHaveLength(1);
    expect(rpcCallsTo(STEPS_RPC)[0].args.p_patch).toEqual({
      channel_id: null,
    });
    expect(automation('auto-a-on')).toMatchObject({
      channel_id: null,
      is_active: true,
    });
    expect(fake.writes).toHaveLength(0);
  });

  it('trocar passos apaga e regrava só os da automação', async () => {
    await updateAutomation(userCtx(fake.db), {
      id: 'auto-a',
      patch: {
        steps: [{ step_type: 'send_message', step_config: { text: 'novo' } }],
      },
    });
    const steps = fake.tables.automation_steps;
    expect(steps.find((s) => s.id === 'st-b')).toBeDefined();
    expect(steps.filter((s) => s.automation_id === 'auto-a')).toEqual([
      expect.objectContaining({ step_config: { text: 'novo' } }),
    ]);
  });

  it('linhas dos passos: sem automation_id, pais resolvidos na mesma lista', async () => {
    await updateAutomation(userCtx(fake.db), {
      id: 'auto-a',
      patch: {
        steps: [
          {
            step_type: 'condition',
            step_config: {},
            branches: {
              yes: [{ step_type: 'send_message', step_config: { text: 's' } }],
              no: [{ step_type: 'add_tag', step_config: {} }],
            },
          },
        ],
      },
    });
    const rows = rpcCallsTo(STEPS_RPC)[0].args.p_steps as Row[];
    expect(rows).toHaveLength(3);
    const ids = new Set(rows.map((r) => r.id));
    for (const r of rows) {
      expect(r).not.toHaveProperty('automation_id');
      if (r.parent_step_id) expect(ids.has(r.parent_step_id)).toBe(true);
    }
    expect(rows.filter((r) => r.parent_step_id === rows[0].id)).toEqual([
      expect.objectContaining({ branch: 'yes', step_type: 'send_message' }),
      expect.objectContaining({ branch: 'no', step_type: 'add_tag' }),
    ]);
  });
});

// ---------------------------------------------------------------------------
// SPEC 090 Q-12 — troca atômica (migração 114). Antes, `updateAutomation`
// fazia UPDATE, DELETE dos passos e INSERT em chamadas separadas: uma falha
// no INSERT deixava a automação ATIVA sem passos e com o cabeçalho novo.
// ---------------------------------------------------------------------------
describe('Q-12 — cabeçalho e passos numa transação', () => {
  it('falha no meio da troca: 500, cabeçalho e passos intactos, nada gravado fora da RPC', async () => {
    // `failOn` derruba também as escritas diretas nos passos: o código
    // antigo gravava o nome e só então falhava ao trocar os passos.
    useDb(
      { failOn: ['automation_steps'] },
      {
        failWith: {
          automation_steps_replace_for_account: {
            code: '23505',
            message: 'duplicate key value violates unique constraint',
          },
        },
      }
    );
    await expectServiceError(
      updateAutomation(apiCtx(fake.db), {
        id: 'auto-a-on',
        patch: {
          name: 'Nome novo',
          steps: [{ step_type: 'send_message', step_config: { text: 'x' } }],
        },
      }),
      'internal',
      500
    );
    expect(automation('auto-a-on')).toMatchObject({
      name: 'Ativa',
      is_active: true,
    });
    expect(
      fake.tables.automation_steps.filter(
        (s) => s.automation_id === 'auto-a-on'
      )
    ).toEqual([expect.objectContaining({ id: 'st-on' })]);
    expect(fake.writes).toHaveLength(0);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('a 114 não aplicada (PGRST202): 503, nada gravado, sem caminho antigo', async () => {
    useDb(
      {},
      {
        failWith: {
          automation_steps_replace_for_account: {
            code: 'PGRST202',
            message: 'Could not find the function',
          },
        },
      }
    );
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expectServiceError(
      updateAutomation(apiCtx(fake.db), {
        id: 'auto-a',
        patch: { name: 'X' },
      }),
      'internal',
      503
    );
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining('migration 114 not applied')
    );
    errSpy.mockRestore();
    expect(fake.writes).toHaveLength(0);
    expect(automation('auto-a')?.name).toBe('Da A');
  });

  it('RPC diz 42501 (outra conta, corrida com DELETE): 404', async () => {
    fake = fakeDb(seed(), {
      rpc: {
        [STEPS_RPC]: () =>
          ({
            data: null,
            error: {
              code: '42501',
              message: 'Automation not found or not accessible',
            },
          }) as never,
      },
    });
    await expectServiceError(
      updateAutomation(apiCtx(fake.db), { id: 'auto-a', patch: { name: 'X' } }),
      'not_found',
      404
    );
  });

  it('"permission denied" (grant errado) não vira 404: é erro do servidor', async () => {
    fake = fakeDb(seed(), {
      rpc: {
        [STEPS_RPC]: () =>
          ({
            data: null,
            error: {
              code: '42501',
              message:
                'permission denied for function automation_steps_replace_for_account',
            },
          }) as never,
      },
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expectServiceError(
      updateAutomation(apiCtx(fake.db), { id: 'auto-a', patch: { name: 'X' } }),
      'internal',
      500
    );
    errSpy.mockRestore();
  });

  it('criar ativa com passos: nasce inativa e liga na MESMA chamada que grava os passos', async () => {
    const out = await createAutomation(apiCtx(fake.db), {
      name: 'Ligada',
      trigger_type: 'new_message_received',
      is_active: true,
      steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
    });
    const row = out.dryRun ? null : out.value;
    const insert = fake.writes.find(
      (w) => w.table === 'automations' && w.op === 'insert'
    )!;
    expect(insert.values).toMatchObject({ is_active: false });
    expect(rpcCallsTo(STEPS_RPC)).toEqual([
      expect.objectContaining({
        args: expect.objectContaining({
          p_account: A,
          p_automation: row!.id,
          p_patch: { is_active: true },
        }),
      }),
    ]);
    expect(row!.is_active).toBe(true);
    expect(automation(row!.id as string)?.is_active).toBe(true);
    expect(
      fake.tables.automation_steps.filter((s) => s.automation_id === row!.id)
    ).toHaveLength(1);
  });

  it('criar: passos que falham desfazem a automação (não sobra ativa sem passos)', async () => {
    useDb(
      {},
      {
        failWith: {
          automation_steps_replace_for_account: {
            code: '23514',
            message: 'check constraint',
          },
        },
      }
    );
    const before = fake.tables.automations.length;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expectServiceError(
      createAutomation(apiCtx(fake.db), {
        name: 'Ligada',
        trigger_type: 'new_message_received',
        is_active: true,
        steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
      }),
      'internal',
      500
    );
    errSpy.mockRestore();
    expect(fake.tables.automations).toHaveLength(before);
    const del = fake.writes.find(
      (w) => w.table === 'automations' && w.op === 'delete'
    )!;
    expect(del.filters).toEqual(
      expect.arrayContaining([{ op: 'eq', column: 'account_id', value: A }])
    );
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('criar sem passos não chama a RPC', async () => {
    await createAutomation(apiCtx(fake.db), {
      name: 'Vazia',
      trigger_type: 'new_message_received',
    });
    expect(fake.rpcCalls).toHaveLength(0);
  });

  it('duplicar: passos que falham desfazem a cópia', async () => {
    useDb(
      {},
      {
        failWith: {
          automation_steps_replace_for_account: {
            code: '23505',
            message: 'duplicate key',
          },
        },
      }
    );
    const before = fake.tables.automations.length;
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expectServiceError(
      duplicateAutomation(apiCtx(fake.db), { id: 'auto-a' }),
      'internal',
      500
    );
    errSpy.mockRestore();
    expect(fake.tables.automations).toHaveLength(before);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('duplicar: passos remapeados pela RPC, pai apontando para a cópia', async () => {
    fake.tables.automation_steps.push({
      id: 'st-child',
      automation_id: 'auto-a',
      parent_step_id: 'st-1',
      branch: 'yes',
      step_type: 'add_tag',
      step_config: {},
      position: 0,
    });
    const out = await duplicateAutomation(apiCtx(fake.db), { id: 'auto-a' });
    const copy = out.dryRun ? null : out.value;
    const rows = rpcCallsTo(STEPS_RPC)[0].args.p_steps as Row[];
    expect(rpcCallsTo(STEPS_RPC)[0].args.p_automation).toBe(copy!.id);
    expect(rows).toHaveLength(2);
    const parent = rows.find((r) => r.step_type === 'send_message')!;
    const child = rows.find((r) => r.step_type === 'add_tag')!;
    expect(parent.id).not.toBe('st-1');
    expect(child.parent_step_id).toBe(parent.id);
    // O original continua com os passos dele.
    expect(
      fake.tables.automation_steps.filter((s) => s.automation_id === 'auto-a')
    ).toHaveLength(2);
  });
});

describe('Q-24 — ativação validada sob a trava e esperas pendentes', () => {
  /**
   * Banco cuja RPC deixa `meanwhile` mexer na linha ANTES de rodar: é a
   * gravação concorrente que chega entre a leitura (e a validação) do
   * serviço e a transação da RPC.
   */
  function useDbWithRace(meanwhile: (s: Record<string, Row[]>) => void) {
    const s = seed();
    for (const a of s.automations) a.updated_at = '2026-12-04T10:00:00.000Z';
    const rpcs = replaceRpcs(s);
    fake = fakeDb(s, {
      rpc: {
        [STEPS_RPC]: (args) => {
          meanwhile(s);
          return rpcs[STEPS_RPC](args);
        },
      },
    });
  }

  it('editar uma ativa manda à RPC o is_active e o updated_at lidos', async () => {
    const s = seed();
    s.automations[1].updated_at = '2026-12-04T10:00:00.000Z';
    fake = fakeDb(s, { rpc: replaceRpcs(s) });

    await updateAutomation(userCtx(fake.db), {
      id: 'auto-a-on',
      patch: { name: 'Nova' },
    });
    expect(rpcCallsTo(STEPS_RPC)[0].args).toMatchObject({
      p_expected_active: true,
      p_expected_updated_at: '2026-12-04T10:00:00.000Z',
    });
  });

  it('troca de passos entre a validação e a gravação de uma ativa → 409 modified, nada gravado', async () => {
    // Outra gravação troca os passos por uma lista vazia (que a validação
    // de ativa recusaria) depois que este PATCH validou os passos antigos.
    useDbWithRace((s) => {
      s.automation_steps = s.automation_steps.filter(
        (r) => r.automation_id !== 'auto-a-on'
      );
      s.automations[1].updated_at = '2026-12-04T10:00:05.000Z';
    });

    const err = await expectServiceError(
      updateAutomation(userCtx(fake.db), {
        id: 'auto-a-on',
        patch: { name: 'Só o nome' },
      }),
      'invalid_state',
      409
    );
    expect(err.message).toBe(AUTOMATION_CHANGED_MESSAGE);
    expect(err.details).toEqual({ reason: 'modified' });
    expect(automation('auto-a-on')?.name).toBe('Ativa');
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('rascunho ativado por outra gravação no meio: trocar os passos sem validar → 409, passos intactos', async () => {
    useDbWithRace((s) => {
      s.automations[0].is_active = true;
      s.automations[0].updated_at = '2026-12-04T10:00:05.000Z';
    });

    await expectServiceError(
      updateAutomation(userCtx(fake.db), {
        id: 'auto-a',
        patch: { steps: [] },
      }),
      'invalid_state',
      409
    );
    expect(
      fake.tables.automation_steps.filter((r) => r.automation_id === 'auto-a')
    ).toHaveLength(1);
  });

  it('ativar (setAutomationActive) também confere o updated_at lido', async () => {
    useDbWithRace((s) => {
      s.automations[0].updated_at = '2026-12-04T10:00:05.000Z';
    });
    await expectServiceError(
      setAutomationActive(userCtx(fake.db), { id: 'auto-a', active: true }),
      'invalid_state',
      409
    );
    expect(automation('auto-a')?.is_active).toBe(false);
  });

  it('trocar passos com ids novos realoca a espera do ramo para a condição nova e cancela a órfã', async () => {
    const s = seed();
    s.automation_steps = s.automation_steps.filter(
      (r) => r.automation_id !== 'auto-a'
    );
    s.automation_steps.push(
      {
        id: 'cond-old',
        automation_id: 'auto-a',
        parent_step_id: null,
        branch: null,
        step_type: 'condition',
        step_config: {},
        position: 0,
      },
      {
        id: 'wait-old',
        automation_id: 'auto-a',
        parent_step_id: 'cond-old',
        branch: 'yes',
        step_type: 'wait',
        step_config: { amount: 1, unit: 'days' },
        position: 0,
      },
      {
        id: 'send-old',
        automation_id: 'auto-a',
        parent_step_id: 'cond-old',
        branch: 'yes',
        step_type: 'send_message',
        step_config: { text: 'depois' },
        position: 1,
      }
    );
    s.automation_logs = [
      { id: 'log-1', automation_id: 'auto-a', status: 'partial' },
      { id: 'log-2', automation_id: 'auto-a', status: 'partial' },
    ];
    s.automation_pending_executions = [
      {
        id: 'pe-ramo',
        automation_id: 'auto-a',
        log_id: 'log-1',
        parent_step_id: 'cond-old',
        branch: 'yes',
        next_step_position: 1,
        status: 'pending',
      },
      {
        // Dano antigo: o pai sumiu (FK ON DELETE SET NULL).
        id: 'pe-orfa',
        automation_id: 'auto-a',
        log_id: 'log-2',
        parent_step_id: null,
        branch: 'yes',
        next_step_position: 1,
        status: 'pending',
      },
    ];
    fake = fakeDb(s, { rpc: replaceRpcs(s) });

    // O painel e a v1 mandam a árvore SEM ids: tudo nasce com id novo.
    await updateAutomation(userCtx(fake.db), {
      id: 'auto-a',
      patch: {
        steps: [
          {
            step_type: 'condition',
            step_config: {},
            branches: {
              yes: [
                {
                  step_type: 'wait',
                  step_config: { amount: 1, unit: 'days' },
                },
                { step_type: 'send_message', step_config: { text: 'novo' } },
              ],
              no: [],
            },
          },
        ],
      },
    });

    const newCond = fake.tables.automation_steps.find(
      (r) => r.automation_id === 'auto-a' && r.step_type === 'condition'
    );
    expect(newCond?.id).not.toBe('cond-old');
    const pe = fake.tables.automation_pending_executions;
    expect(pe.find((r) => r.id === 'pe-ramo')).toMatchObject({
      status: 'pending',
      parent_step_id: newCond?.id,
      branch: 'yes',
      next_step_position: 1,
    });
    expect(pe.find((r) => r.id === 'pe-orfa')?.status).toBe('failed');
    expect(
      fake.tables.automation_logs.find((r) => r.id === 'log-2')
    ).toMatchObject({
      status: 'failed',
      error_message: WAIT_CANCELLED_MESSAGE,
    });
    expect(
      fake.tables.automation_logs.find((r) => r.id === 'log-1')?.status
    ).toBe('partial');

    // A atividade de edição diz quantas execuções foram canceladas.
    const updated = recordActivity.mock.calls
      .map((c) => c[1] as { action: string; metadata?: unknown })
      .find((a) => a.action === 'automation.updated');
    expect(updated?.metadata).toEqual({ fields: [], waits_cancelled: 1 });
  });

  it('id de passo de outra automação → 400, nada gravado', async () => {
    await expectServiceError(
      updateAutomation(userCtx(fake.db), {
        id: 'auto-a',
        patch: {
          steps: [{ id: 'st-b', step_type: 'send_message', step_config: {} }],
        },
      }),
      'bad_request',
      400
    );
    expect(
      fake.tables.automation_steps.find((r) => r.id === 'st-b')
    ).toMatchObject({ automation_id: 'auto-b' });
  });
});

describe('forma do corpo', () => {
  it('is_active que não é booleano → bad_request, nada gravado', async () => {
    await expectServiceError(
      updateAutomation(userCtx(fake.db), {
        id: 'auto-a',
        patch: { is_active: 'true' },
      }),
      'bad_request',
      400
    );
    await expectServiceError(
      createAutomation(userCtx(fake.db), {
        name: 'X',
        trigger_type: 'new_message_received',
        is_active: 'yes',
      }),
      'bad_request',
      400
    );
    expect(fake.writes).toHaveLength(0);
  });

  it('is_active null na criação continua valendo como rascunho', async () => {
    const out = await createAutomation(userCtx(fake.db), {
      name: 'X',
      trigger_type: 'new_message_received',
      is_active: null,
    });
    expect(out.dryRun ? null : out.value.is_active).toBe(false);
  });

  it('corpo que não é objeto → bad_request (antes: TypeError, 500)', async () => {
    for (const patch of [5, 'x', ['name']]) {
      await expectServiceError(
        updateAutomation(userCtx(fake.db), {
          id: 'auto-a',
          patch: patch as unknown as Record<string, unknown>,
        }),
        'bad_request',
        400
      );
    }
    expect(fake.writes).toHaveLength(0);
  });
});

describe('setAutomationActive', () => {
  it('ativar válida → is_active e atividade enabled', async () => {
    await setAutomationActive(apiCtx(fake.db), { id: 'auto-a', active: true });
    expect(automation('auto-a')?.is_active).toBe(true);
    expect(recordActivity).toHaveBeenCalledTimes(1);
    expect(recordActivity).toHaveBeenCalledWith(
      fake.db,
      expect.objectContaining({ action: 'automation.enabled' })
    );
  });

  it('ativar sem passos → validation_failed, continua inativa', async () => {
    fake.tables.automation_steps = [];
    await expectServiceError(
      setAutomationActive(apiCtx(fake.db), { id: 'auto-a', active: true }),
      'validation_failed',
      422
    );
    expect(automation('auto-a')?.is_active).toBe(false);
  });

  it('desativar de outra conta → 404', async () => {
    await expectServiceError(
      setAutomationActive(apiCtx(fake.db), { id: 'auto-b', active: false }),
      'not_found',
      404
    );
  });
});

describe('duplicateAutomation', () => {
  it('pela API: cópia inativa, autor = dono, passos copiados', async () => {
    const out = await duplicateAutomation(apiCtx(fake.db), { id: 'auto-a' });
    const copy = out.dryRun ? null : out.value;
    expect(copy).toMatchObject({
      account_id: A,
      user_id: 'owner-a',
      name: 'Da A (Copy)',
      is_active: false,
    });
    expect(
      fake.tables.automation_steps.filter((s) => s.automation_id === copy!.id)
    ).toHaveLength(1);
  });

  it('a cópia herda o canal do original (Q-11)', async () => {
    const out = await duplicateAutomation(apiCtx(fake.db), {
      id: 'auto-a-on',
    });
    const copy = out.dryRun ? null : out.value;
    expect(copy).toMatchObject({ channel_id: 'ch-a', is_active: false });
  });

  it('original sem canal → cópia sem canal (Q-11)', async () => {
    const out = await duplicateAutomation(apiCtx(fake.db), { id: 'auto-a' });
    const copy = out.dryRun ? null : out.value;
    expect(copy!.channel_id).toBeNull();
  });

  it('de outra conta → 404, nada gravado', async () => {
    await expectServiceError(
      duplicateAutomation(apiCtx(fake.db), { id: 'auto-b' }),
      'not_found',
      404
    );
    expect(fake.writes).toHaveLength(0);
  });

  it('falha ao ler os passos → 500 sem deixar cópia órfã', async () => {
    const failing = fakeDb(seed(), { failOn: ['automation_steps'] });
    await expectServiceError(
      duplicateAutomation(apiCtx(failing.db), { id: 'auto-a' }),
      'internal',
      500
    );
    expect(failing.writes).toHaveLength(0);
  });
});

describe('deleteAutomation', () => {
  it('apaga a da conta e registra deleted com o nome', async () => {
    const out = await deleteAutomation(apiCtx(fake.db), { id: 'auto-a' });
    expect(out).toEqual({ dryRun: false, value: { id: 'auto-a' } });
    expect(automation('auto-a')).toBeUndefined();
    const del = fake.writes.find((w) => w.op === 'delete')!;
    expect(del.filters).toEqual(
      expect.arrayContaining([{ op: 'eq', column: 'account_id', value: A }])
    );
    expect(recordActivity).toHaveBeenCalledWith(
      fake.db,
      expect.objectContaining({
        action: 'automation.deleted',
        resourceLabel: 'Da A',
      })
    );
  });

  it('de outra conta → 404, não apaga, não registra', async () => {
    await expectServiceError(
      deleteAutomation(apiCtx(fake.db), { id: 'auto-b' }),
      'not_found',
      404
    );
    expect(automation('auto-b')).toBeDefined();
    expect(recordActivity).not.toHaveBeenCalled();
  });
});
