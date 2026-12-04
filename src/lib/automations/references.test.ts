import { describe, expect, it } from 'vitest';

import { fakeDb } from '@/lib/ai/tools/test-fake-db';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

import {
  assertAutomationReferences,
  collectAutomationReferences,
} from './references';

// SPEC 090 F5: ids guardados em gatilho e passos têm de ser da conta. O
// banco em memória tem duas contas e aplica os filtros de verdade.

const A = 'acct-a';
const U = (n: number) =>
  `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000099';

function ctxWith() {
  const fake = fakeDb({
    tags: [
      { id: U(1), account_id: A },
      { id: OTHER, account_id: 'acct-b' },
    ],
    pipelines: [{ id: U(2), account_id: A }],
    pipeline_stages: [{ id: U(3), pipeline_id: U(2) }],
    channels: [{ id: U(4), account_id: A }],
    custom_fields: [{ id: U(5), account_id: A }],
    profiles: [
      { user_id: U(6), account_id: A, account_role: 'agent' },
      { user_id: U(7), account_id: A, account_role: 'viewer' },
    ],
  });
  const ctx: ServiceCtx = {
    db: fake.db,
    accountId: A,
    actor: { kind: 'user', userId: 'u', role: 'agent' },
  };
  return { ctx, fake };
}

const stepsWith = (overrides: Record<string, unknown> = {}) => ({
  trigger_config: { audience_tag_id: U(1) },
  steps: [
    { step_type: 'add_tag', step_config: { tag_id: U(1) } },
    { step_type: 'assign_conversation', step_config: { agent_id: U(6) } },
    {
      step_type: 'create_deal',
      step_config: { pipeline_id: U(2), stage_id: U(3), title: 't' },
    },
    {
      step_type: 'update_contact_field',
      step_config: { field: `custom:${U(5)}`, value: 'v' },
    },
    {
      step_type: 'condition',
      step_config: { subject: 'tag_presence', operand: U(1) },
      branches: {
        no: [
          {
            step_type: 'send_message',
            step_config: {
              text: 'x',
              on_window_closed: 'fallback_channel',
              fallback_channel_id: U(4),
            },
          },
        ],
      },
    },
  ],
  ...overrides,
});

async function errorOf(p: Promise<void>): Promise<ServiceError | null> {
  return p.then(
    () => null,
    (e: ServiceError) => e
  );
}

describe('collectAutomationReferences', () => {
  it('acha toda referência, com o caminho do issue', () => {
    expect(
      collectAutomationReferences(stepsWith()).map((r) => [r.kind, r.path])
    ).toEqual([
      ['tag', 'trigger.audience_tag_id'],
      ['tag', 'steps[0].tag_id'],
      ['member', 'steps[1].agent_id'],
      ['pipeline', 'steps[2].pipeline_id'],
      ['stage', 'steps[2].stage_id'],
      ['custom_field', 'steps[3].field'],
      ['tag', 'steps[4].operand'],
      ['channel', 'steps[4].no.steps[0].fallback_channel_id'],
    ]);
  });

  it('vazio não é referência (rascunho incompleto passa)', () => {
    expect(
      collectAutomationReferences({
        trigger_config: { tag_id: '' },
        steps: [{ step_type: 'add_tag', step_config: { tag_id: '  ' } }],
      })
    ).toEqual([]);
  });
});

describe('assertAutomationReferences', () => {
  it('tudo da conta: passa', async () => {
    const { ctx } = ctxWith();
    expect(await errorOf(assertAutomationReferences(ctx, stepsWith()))).toBe(
      null
    );
  });

  it('etiqueta de outra conta, não-uuid e membro sem papel de atendimento → 400 com os caminhos', async () => {
    const { ctx } = ctxWith();
    const err = await errorOf(
      assertAutomationReferences(ctx, {
        trigger_config: { tag_id: OTHER },
        steps: [
          { step_type: 'remove_tag', step_config: { tag_id: 'nao-uuid' } },
          { step_type: 'assign_conversation', step_config: { agent_id: U(7) } },
        ],
      })
    );
    expect(err?.code).toBe('invalid_reference');
    expect(err?.status).toBe(400);
    expect(
      (err?.details?.references as { path: string }[]).map((r) => r.path)
    ).toEqual(['trigger.tag_id', 'steps[0].tag_id', 'steps[1].agent_id']);
  });

  it('etapa de OUTRO funil da conta é recusada', async () => {
    const { ctx, fake } = ctxWith();
    fake.tables.pipelines.push({ id: U(8), account_id: A });
    const err = await errorOf(
      assertAutomationReferences(ctx, {
        steps: [
          {
            step_type: 'create_deal',
            step_config: { pipeline_id: U(8), stage_id: U(3), title: 't' },
          },
        ],
      })
    );
    expect(err?.code).toBe('invalid_reference');
  });

  it('uuid da conta em MAIÚSCULAS passa (o banco devolve em minúsculas)', async () => {
    const { ctx } = ctxWith();
    const up = (s: string) => s.toUpperCase();
    expect(
      await errorOf(
        assertAutomationReferences(ctx, {
          trigger_config: { tag_id: up(U(1)) },
          steps: [
            {
              step_type: 'create_deal',
              step_config: {
                pipeline_id: up(U(2)),
                stage_id: up(U(3)),
                title: 't',
              },
            },
            {
              step_type: 'assign_conversation',
              step_config: { agent_id: up(U(6)) },
            },
          ],
        })
      )
    ).toBe(null);
  });

  it('id com espaço em volta ou que nem é string é recusado, nunca gravado sem conferir', async () => {
    const { ctx } = ctxWith();
    const err = await errorOf(
      assertAutomationReferences(ctx, {
        steps: [
          { step_type: 'add_tag', step_config: { tag_id: ` ${U(1)} ` } },
          { step_type: 'remove_tag', step_config: { tag_id: 42 } },
        ],
      })
    );
    expect(err?.code).toBe('invalid_reference');
    expect(
      (err?.details?.references as { path: string }[]).map((r) => r.path)
    ).toEqual(['steps[0].tag_id', 'steps[1].tag_id']);
  });

  it('falha de leitura → 500 internal (nunca passa sem conferir)', async () => {
    const fake = fakeDb({}, { failOn: ['tags'] });
    const err = await errorOf(
      assertAutomationReferences(
        {
          db: fake.db,
          accountId: A,
          actor: { kind: 'user', userId: 'u', role: 'agent' },
        },
        { trigger_config: { tag_id: U(1) } }
      )
    );
    expect(err?.code).toBe('internal');
  });
});
