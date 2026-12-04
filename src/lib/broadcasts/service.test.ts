import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

// SPEC 090 F7: o serviço de disparos contra um banco em memória com DUAS
// contas e o cliente service_role da API (sem RLS). Os `.eq()` são
// aplicados de verdade: um serviço que esquecesse `account_id` acharia,
// alteraria ou apagaria o disparo da outra conta, e o teste veria.
//
// O caminho do painel (`planDashboardBroadcast`/`scheduleDashboardBroadcast`)
// é simulado com a MESMA adoção do real — `UPDATE … WHERE id AND
// account_id AND status = 'draft'`, zero linhas = `draft_not_found` —, que
// é o que impede o envio em dobro. Nada aqui fala com a Meta.

const recordActivity = vi.fn<(...args: unknown[]) => Promise<void>>(
  async () => {}
);
vi.mock('@/lib/activity/record', () => ({
  recordActivity: (...args: unknown[]) => recordActivity(...args),
}));

const logBroadcastAudit = vi.fn<(...args: unknown[]) => Promise<void>>(
  async () => {}
);
vi.mock('./audit', () => ({
  logBroadcastAudit: (...args: unknown[]) => logBroadcastAudit(...args),
}));

const stageAudience = vi.fn<(...args: unknown[]) => Promise<unknown>>(
  async () => ({})
);
vi.mock('@/lib/audience/stage', () => ({
  stageAudience: (...args: unknown[]) => stageAudience(...args),
}));

const estimateAudience = vi.fn<(...args: unknown[]) => Promise<number>>(
  async () => 10
);
vi.mock('@/lib/audience/estimate', () => ({
  estimateAudience: (...args: unknown[]) => estimateAudience(...args),
}));

/** `n` contatos enviáveis (o banco falso não tem `.range`). */
function contactsList(n: number, extra: Record<string, unknown> = {}) {
  return Array.from({ length: n }, (_, i) => ({
    id: `c-${i}`,
    opt_in_status: 'unknown',
    whatsapp_status: null,
    ...extra,
  }));
}
const resolveAudienceContacts = vi.fn<
  (...args: unknown[]) => Promise<unknown[]>
>(async () => contactsList(10));
vi.mock('@/lib/audience/resolve', () => ({
  resolveAudienceContacts: (...args: unknown[]) =>
    resolveAudienceContacts(...args),
}));

const assertAccountCanBroadcast = vi.fn<(...args: unknown[]) => Promise<void>>(
  async () => {}
);
vi.mock('@/lib/whatsapp/broadcast-core', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('@/lib/whatsapp/broadcast-core')>();
  return {
    ...real,
    assertAccountCanBroadcast: (...args: unknown[]) =>
      assertAccountCanBroadcast(...args),
    assertBroadcastTemplateChannel: vi.fn(async () => {}),
  };
});

vi.mock('@/lib/whatsapp/cloud-channels', () => ({
  resolveCloudConfig: vi.fn(async () => ({
    channel: { id: 'ch-a' },
    config: { waba_id: 'waba-a' },
  })),
}));

vi.mock('@/lib/whatsapp/template-waba', () => ({
  findTemplateRowForWaba: vi.fn(async () => ({ category: 'MARKETING' })),
}));

const loadAccountQuota = vi.fn<(...args: unknown[]) => Promise<unknown>>(
  async () => ({ configured: true, snapshot: { batchLimit: 1000 } })
);
vi.mock('@/lib/whatsapp/messaging-limit-server', () => ({
  loadAccountQuota: (...args: unknown[]) => loadAccountQuota(...args),
}));

/** A adoção do caminho do painel: o rascunho vira `to` ou nada muda. */
async function adoptDraft(
  db: SupabaseClient,
  accountId: string,
  id: string,
  patch: Record<string, unknown>,
  expectedUpdatedAt?: string
): Promise<void> {
  const { BroadcastError } = await import('@/lib/whatsapp/broadcast-core');
  let q = db
    .from('broadcasts')
    .update(patch)
    .eq('id', id)
    .eq('account_id', accountId)
    .eq('status', 'draft');
  // Q-14: a mesma precondição do real (`materializeArm`/agendamento).
  if (expectedUpdatedAt !== undefined)
    q = q.eq('updated_at', expectedUpdatedAt);
  const { data } = await q.select('id').maybeSingle();
  if (!data) {
    const { data: now } = await db
      .from('broadcasts')
      .select('status')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle();
    if (expectedUpdatedAt !== undefined && now?.status === 'draft') {
      throw new BroadcastError('draft_changed', 'Draft changed.', 409);
    }
    throw new BroadcastError('draft_not_found', 'Draft not found.', 404);
  }
}

/**
 * Hook para o `PATCH` intercalado (Q-14): roda DEPOIS de o serviço ler o
 * rascunho e ANTES da adoção — o pior momento.
 */
const beforeAdopt: { run: (() => Promise<void>) | null } = { run: null };

const planDashboardBroadcast = vi.fn(
  async (
    db: SupabaseClient,
    p: {
      accountId: string;
      adoptBroadcastId: string;
      expectedUpdatedAt?: string;
    }
  ) => {
    await beforeAdopt.run?.();
    await adoptDraft(
      db,
      p.accountId,
      p.adoptBroadcastId,
      { status: 'sending' },
      p.expectedUpdatedAt
    );
    return {
      broadcastId: p.adoptBroadcastId,
      channelId: 'ch-a',
      planned: [{ to: '5511999990001' }, { to: '5511999990002' }],
      rejected: 0,
      totalRecipients: 2,
      excludedOptedOut: 1,
      excludedInvalidWhatsapp: 0,
    };
  }
);
const scheduleDashboardBroadcast = vi.fn(
  async (
    db: SupabaseClient,
    p: {
      accountId: string;
      adoptBroadcastId: string;
      scheduledAt: Date;
      timeZone: string;
      windowOverride: boolean;
      expectedUpdatedAt?: string;
    }
  ) => {
    await beforeAdopt.run?.();
    await adoptDraft(
      db,
      p.accountId,
      p.adoptBroadcastId,
      {
        status: 'scheduled',
        scheduled_at: p.scheduledAt.toISOString(),
        scheduled_timezone: p.timeZone,
        window_override: p.windowOverride,
      },
      p.expectedUpdatedAt
    );
    return {
      broadcastId: p.adoptBroadcastId,
      scheduledAt: p.scheduledAt.toISOString(),
    };
  }
);
vi.mock('@/lib/whatsapp/broadcast-dispatch', () => ({
  planDashboardBroadcast: (...args: unknown[]) =>
    planDashboardBroadcast(
      ...(args as Parameters<typeof planDashboardBroadcast>)
    ),
  scheduleDashboardBroadcast: (...args: unknown[]) =>
    scheduleDashboardBroadcast(
      ...(args as Parameters<typeof scheduleDashboardBroadcast>)
    ),
}));

import { fakeDb, untouchableDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { WrittenRef } from '@/lib/service/read-after-write';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';
import { BroadcastError } from '@/lib/whatsapp/broadcast-core';

import {
  createBroadcastDraft,
  deleteBroadcastDraft,
  draftAudienceOf,
  fromBroadcastError,
  getBroadcast,
  scheduleBroadcastDraft,
  sendBroadcastDraft,
  unscheduleBroadcast,
  updateBroadcastDraft,
  type BroadcastRow,
} from './service';

const A = 'acct-a';
const B = 'acct-b';

const DRAFT_A = '11111111-1111-4111-8111-111111111111';
const SCHED_A = '22222222-2222-4222-8222-222222222222';
const AB_A = '33333333-3333-4333-8333-333333333333';
const AB_B = '44444444-4444-4444-8444-444444444444';
const DRAFT_B = '55555555-5555-4555-8555-555555555555';
const SENT_A = '66666666-6666-4666-8666-666666666666';
const STAGED_A = '77777777-7777-4777-8777-777777777777';
const NOAUD_A = '88888888-8888-4888-8888-888888888888';

const TAG_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TAG_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

// Segunda-feira, 12:00 em São Paulo: dentro da janela padrão.
const NOW = new Date('2026-12-07T15:00:00Z');
// Terça, 12:00 em São Paulo (dentro); domingo, 12:00 (fora).
const TUESDAY_NOON = new Date('2026-12-08T15:00:00Z');
const SUNDAY_NOON = new Date('2026-12-13T15:00:00Z');

function broadcast(over: Row): Row {
  return {
    account_id: A,
    name: 'Campanha',
    status: 'draft',
    source: 'dashboard',
    template_name: 'promo',
    template_language: 'pt_BR',
    template_variables: {},
    audience_filter: { type: 'tags', tagIds: [TAG_A], excludeTagIds: [] },
    channel_id: null,
    header_media_url: null,
    check_before_send: false,
    scheduled_at: null,
    scheduled_timezone: null,
    window_override: false,
    variant_label: null,
    parent_broadcast_id: null,
    ab_split_percent: null,
    total_recipients: 0,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: null,
    ...over,
  };
}

function seed(): Record<string, Row[]> {
  const scheduled = {
    status: 'scheduled',
    scheduled_at: '2026-12-08T15:00:00.000Z',
    scheduled_timezone: 'America/Sao_Paulo',
    window_override: true,
  };
  return {
    broadcasts: [
      broadcast({ id: DRAFT_A, name: 'Rascunho A' }),
      broadcast({ id: SCHED_A, name: 'Agendado A', ...scheduled }),
      broadcast({
        id: AB_A,
        name: 'Teste A/B',
        variant_label: 'A',
        ab_split_percent: 50,
        ...scheduled,
      }),
      broadcast({
        id: AB_B,
        name: 'Teste A/B (B)',
        variant_label: 'B',
        parent_broadcast_id: AB_A,
        ...scheduled,
      }),
      broadcast({ id: DRAFT_B, account_id: B, name: 'Rascunho B' }),
      broadcast({ id: SENT_A, name: 'Enviado', status: 'sent' }),
      broadcast({
        id: STAGED_A,
        name: 'Planilha',
        audience_filter: { type: 'csv', importedRows: 2 },
      }),
      broadcast({ id: NOAUD_A, name: 'Sem audiência', audience_filter: null }),
    ],
    broadcast_audience_staging: [
      { id: 'st-1', broadcast_id: STAGED_A, account_id: A },
      { id: 'st-2', broadcast_id: STAGED_A, account_id: A },
    ],
    tags: [
      { id: TAG_A, account_id: A },
      { id: TAG_B, account_id: B },
    ],
    channels: [{ id: 'ch-a', account_id: A }],
    custom_fields: [],
    message_templates: [
      {
        id: 'tpl-a',
        account_id: A,
        name: 'promo',
        language: 'pt_BR',
        category: 'MARKETING',
      },
      {
        id: 'tpl-b',
        account_id: B,
        name: 'so_da_b',
        language: 'pt_BR',
        category: 'MARKETING',
      },
    ],
  };
}

const API_ACTOR = {
  kind: 'api' as const,
  apiKeyId: 'key-1',
  apiKeyName: 'Zapier',
  auditUserId: 'owner-a',
};

function ctxFor(
  db: SupabaseClient,
  over: Partial<ServiceCtx> = {}
): ServiceCtx {
  return { db, accountId: A, actor: API_ACTOR, ...over };
}

/** Q-22: once `table` was written, every later read of it fails. */
function breakRereadOf(fake: ReturnType<typeof fakeDb>, table: string) {
  type From = { from: (t: string) => unknown };
  const db = fake.db as unknown as From;
  const from = db.from;
  const broken = fakeDb({}, { failOn: [table] }).db as unknown as From;
  db.from = (t) =>
    t === table && fake.writes.some((w) => w.table === table)
      ? broken.from(t)
      : from(t);
}

function rowOf(tables: Record<string, Row[]>, id: string): Row | undefined {
  return tables.broadcasts.find((r) => r.id === id);
}

async function expectServiceError(
  run: Promise<unknown>,
  code: string,
  status: number
): Promise<ServiceError> {
  const err = await run.then(
    () => {
      throw new Error(`expected ${code}, got success`);
    },
    (e: unknown) => e
  );
  expect(err).toBeInstanceOf(ServiceError);
  expect((err as ServiceError).code).toBe(code);
  expect((err as ServiceError).status).toBe(status);
  return err as ServiceError;
}

/** O claim do cron (`cron/route.ts`), linha por linha: sem `account_id`. */
async function cronClaim(db: SupabaseClient, id: string): Promise<boolean> {
  const { data } = await db
    .from('broadcasts')
    .update({ status: 'sending' })
    .eq('id', id)
    .eq('status', 'scheduled')
    .select('id')
    .maybeSingle();
  return !!data;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  beforeAdopt.run = null;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('fromBroadcastError (P-25, P-5)', () => {
  it('cota de 24 h da Meta vira 409 messaging_limit_exceeded', () => {
    const e = fromBroadcastError(
      new BroadcastError('quota_exceeded', 'tier', 409)
    );
    expect([e.code, e.status]).toEqual(['messaging_limit_exceeded', 409]);
  });

  it('quota de contatos vira a quota de plano (403)', () => {
    const e = fromBroadcastError(
      new BroadcastError('contact_quota_exceeded', 'cheio', 409)
    );
    expect([e.code, e.status]).toEqual(['quota_exceeded', 403]);
    expect(e.details).toEqual({ metric: 'contacts' });
  });

  it('rascunho que deixou de ser rascunho vira 409 invalid_state', () => {
    const e = fromBroadcastError(
      new BroadcastError('draft_not_found', 'x', 404)
    );
    expect([e.code, e.status]).toEqual(['invalid_state', 409]);
  });

  it('erro de servidor não vaza a mensagem crua', () => {
    const e = fromBroadcastError(new BroadcastError('db', 'segredo', 500));
    expect(e.status).toBe(500);
    expect(e.message).not.toContain('segredo');
  });
});

describe('draftAudienceOf', () => {
  it('filtro gravado vale como está', () => {
    expect(
      draftAudienceOf(
        { id: DRAFT_A, audience_filter: { type: 'tags', tagIds: [TAG_A] } },
        false
      )
    ).toMatchObject({ type: 'tags', tagIds: [TAG_A] });
  });

  it('sem filtro e sem triagem: nenhuma audiência, nunca "todos"', () => {
    expect(draftAudienceOf({ id: DRAFT_A, audience_filter: null }, false)).toBe(
      null
    );
    expect(
      draftAudienceOf(
        { id: DRAFT_A, audience_filter: { type: 'csv', importedRows: 3 } },
        false
      )
    ).toBe(null);
  });

  it('marcador csv com linhas de triagem vira staged da própria linha', () => {
    expect(
      draftAudienceOf(
        { id: STAGED_A, audience_filter: { type: 'csv', importedRows: 2 } },
        true
      )
    ).toEqual({ type: 'staged', draftId: STAGED_A });
  });

  it('staged apontando para outra linha é recusado', () => {
    expect(
      draftAudienceOf(
        {
          id: STAGED_A,
          audience_filter: { type: 'staged', draftId: DRAFT_A },
        },
        true
      )
    ).toBe(null);
  });
});

describe('getBroadcast', () => {
  it('disparo de outra conta é 404', async () => {
    const { db } = fakeDb(seed());
    await expectServiceError(
      getBroadcast(ctxFor(db), { id: DRAFT_B }),
      'not_found',
      404
    );
  });

  it('id fora do formato é 404 sem tocar o banco', async () => {
    await expectServiceError(
      getBroadcast(ctxFor(untouchableDb()), { id: 'nao-e-uuid' }),
      'not_found',
      404
    );
  });
});

describe('createBroadcastDraft', () => {
  const base = {
    templateName: 'promo',
    templateLanguage: 'pt_BR',
    variables: {},
  };

  it('cria um rascunho com filtro, sem enviar', async () => {
    const { db, tables } = fakeDb(seed());
    const out = await createBroadcastDraft(ctxFor(db), {
      ...base,
      name: 'Julho',
      audience: { type: 'tags', tagIds: [TAG_A] },
    });
    expect(out.dryRun).toBe(false);
    const row = out.dryRun ? null : out.value;
    expect(row).toMatchObject({ name: 'Julho', status: 'draft' });
    const stored = rowOf(tables, row!.id)!;
    expect(stored).toMatchObject({
      account_id: A,
      user_id: 'owner-a',
      status: 'draft',
      channel_source: 'default',
      audience_filter: { type: 'tags', tagIds: [TAG_A] },
    });
    expect(planDashboardBroadcast).not.toHaveBeenCalled();
    expect(stageAudience).not.toHaveBeenCalled();
    expect(recordActivity).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        action: 'broadcast.created',
        accountId: A,
        actor: expect.objectContaining({ kind: 'api', keyId: 'key-1' }),
      })
    );
  });

  it('etiqueta de outra conta: 400 invalid_reference e nada gravado', async () => {
    const { db, writes } = fakeDb(seed());
    const err = await expectServiceError(
      createBroadcastDraft(ctxFor(db), {
        ...base,
        audience: { type: 'tags', tagIds: [TAG_B] },
      }),
      'invalid_reference',
      400
    );
    expect(err.details).toEqual({
      references: [{ path: 'audience.tag_ids[0]', kind: 'tag', id: TAG_B }],
    });
    expect(writes).toHaveLength(0);
  });

  it('mídia do cabeçalho no Storage de outra conta: 400 invalid_reference (F8)', async () => {
    const { db, writes } = fakeDb(seed());
    const other =
      'https://x.supabase.co/storage/v1/object/public/chat-media/account-acct-b/1700000000000-x.jpg';
    const err = await expectServiceError(
      createBroadcastDraft(ctxFor(db), {
        ...base,
        audience: { type: 'all' },
        headerMediaUrl: other,
      }),
      'invalid_reference',
      400
    );
    expect(err.details).toEqual({
      references: [
        {
          path: 'header_media_url',
          kind: 'media',
          id: 'account-acct-b/1700000000000-x.jpg',
        },
      ],
    });
    expect(writes).toHaveLength(0);
  });

  it('mídia do cabeçalho com ../ para sair da pasta da conta: 400 (F8)', async () => {
    const { db } = fakeDb(seed());
    await expectServiceError(
      createBroadcastDraft(ctxFor(db), {
        ...base,
        audience: { type: 'all' },
        headerMediaUrl:
          'https://x.supabase.co/storage/v1/object/sign/flow-media/account-acct-a/../account-acct-b/y.png',
      }),
      'invalid_reference',
      400
    );
  });

  // Q-20: o parser de URL do `fetch` transforma `%2e%2e` em `..` e `\` em
  // `/` DEPOIS da checagem — a regra da F8 (só `..` literal) deixava
  // passar.
  it.each([
    'https://x.supabase.co/storage/v1/object/public/chat-media/account-acct-a/%252e%252e/account-acct-b/y.png',
    'https://x.supabase.co/storage/v1/object/public/chat-media/account-acct-a/..%5Caccount-acct-b/y.png',
    'https://x.supabase.co/storage/v1/object/public/chat-media/account-acct-a/.%09./account-acct-b/y.png',
  ])('mídia com desvio do parser de URL (%s): 400 (Q-20)', async (url) => {
    const { db, writes } = fakeDb(seed());
    await expectServiceError(
      createBroadcastDraft(ctxFor(db), {
        ...base,
        audience: { type: 'all' },
        headerMediaUrl: url,
      }),
      'invalid_reference',
      400
    );
    expect(writes).toHaveLength(0);
  });

  it('mídia do cabeçalho da própria conta ou URL externa: aceita (F8)', async () => {
    for (const url of [
      'https://x.supabase.co/storage/v1/object/public/chat-media/account-acct-a/1700000000000-x.jpg',
      'https://cdn.example.com/july.jpg',
    ]) {
      const { db } = fakeDb(seed());
      const out = await createBroadcastDraft(ctxFor(db), {
        ...base,
        audience: { type: 'all' },
        headerMediaUrl: url,
      });
      expect(out.dryRun).toBe(false);
    }
  });

  it('template de outra conta: 400 template_not_found', async () => {
    const { db, writes } = fakeDb(seed());
    await expectServiceError(
      createBroadcastDraft(ctxFor(db), {
        ...base,
        templateName: 'so_da_b',
        audience: { type: 'all' },
      }),
      'template_not_found',
      400
    );
    expect(writes).toHaveLength(0);
  });

  it('Q-22: gravou e a releitura falhou → devolve só o id, sem lançar', async () => {
    const fake = fakeDb(seed());
    breakRereadOf(fake, 'broadcasts');
    const before = fake.tables.broadcasts.length;
    const out = await createBroadcastDraft(ctxFor(fake.db), {
      ...base,
      name: 'Julho',
      audience: { type: 'tags', tagIds: [TAG_A] },
    });
    expect(fake.tables.broadcasts).toHaveLength(before + 1);
    const id = fake.tables.broadcasts.at(-1)!.id;
    expect(out).toEqual({ dryRun: false, value: new WrittenRef(id as string) });
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'broadcast.created',
        resourceId: id,
        resourceLabel: 'Julho',
      })
    );
  });

  it('dry run devolve a estimativa e não grava', async () => {
    const { db, writes } = fakeDb(seed());
    const out = await createBroadcastDraft(ctxFor(db, { dryRun: true }), {
      ...base,
      audience: { type: 'all' },
    });
    expect(out).toEqual({
      dryRun: true,
      wouldWrite: expect.objectContaining({
        audience: 'filter',
        estimated_recipients: 10,
      }),
    });
    expect(writes).toHaveLength(0);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it('com recipients, faz o staging na própria linha (sem segunda linha)', async () => {
    const { db, tables } = fakeDb(seed());
    const before = tables.broadcasts.length;
    const out = await createBroadcastDraft(ctxFor(db), {
      ...base,
      recipients: ['5511999990001', '5511999990002'],
    });
    const id = out.dryRun ? '' : out.value.id;
    expect(tables.broadcasts).toHaveLength(before + 1);
    expect(stageAudience).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        accountId: A,
        draftId: id,
        canCreateTags: false,
        audience: expect.objectContaining({
          type: 'csv',
          rows: [
            { phone: '5511999990001', sourceRow: 1 },
            { phone: '5511999990002', sourceRow: 2 },
          ],
        }),
      })
    );
  });

  it('staging estourando a quota de contatos: 403 e a linha é desfeita', async () => {
    const { db, tables } = fakeDb(seed());
    const before = tables.broadcasts.length;
    stageAudience.mockRejectedValueOnce(
      new BroadcastError('contact_quota_exceeded', 'cheio', 409)
    );
    await expectServiceError(
      createBroadcastDraft(ctxFor(db), {
        ...base,
        recipients: ['5511999990001'],
      }),
      'quota_exceeded',
      403
    );
    expect(tables.broadcasts).toHaveLength(before);
  });

  it('nem audience nem recipients (ou os dois) é 400', async () => {
    await expectServiceError(
      createBroadcastDraft(ctxFor(untouchableDb()), base),
      'bad_request',
      400
    );
  });
});

describe('updateBroadcastDraft (P-12)', () => {
  it('Q-26: gravou e a releitura falhou → devolve só o id, sem lançar', async () => {
    const fake = fakeDb(seed());
    breakRereadOf(fake, 'broadcasts');
    const out = await updateBroadcastDraft(ctxFor(fake.db), {
      id: DRAFT_A,
      patch: { name: 'Novo nome' },
    });
    expect(out).toEqual({ dryRun: false, value: new WrittenRef(DRAFT_A) });
    expect(rowOf(fake.tables, DRAFT_A)!.name).toBe('Novo nome');
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'broadcast.updated',
        resourceId: DRAFT_A,
        resourceLabel: 'Novo nome',
      })
    );
  });

  it('edita o rascunho sem mudar o estado e registra broadcast.updated', async () => {
    const { db, tables, writes } = fakeDb(seed());
    const out = await updateBroadcastDraft(ctxFor(db), {
      id: DRAFT_A,
      patch: { name: 'Novo nome' },
    });
    expect(out.dryRun ? null : out.value).toMatchObject({
      name: 'Novo nome',
      status: 'draft',
    });
    const update = writes.find((w) => w.op === 'update')!;
    expect(update.filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'account_id', value: A },
        { op: 'eq', column: 'status', value: 'draft' },
      ])
    );
    expect(rowOf(tables, DRAFT_A)!.status).toBe('draft');
    expect(recordActivity).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        action: 'broadcast.updated',
        metadata: { fields: ['name'], status: 'draft' },
      })
    );
  });

  it('agendado: edita o nome e continua agendado', async () => {
    const { db, tables } = fakeDb(seed());
    await updateBroadcastDraft(ctxFor(db), {
      id: SCHED_A,
      patch: { name: 'Outro' },
    });
    expect(rowOf(tables, SCHED_A)).toMatchObject({
      name: 'Outro',
      status: 'scheduled',
      scheduled_at: '2026-12-08T15:00:00.000Z',
    });
  });

  it('agendado: audiência não muda (409 staged_audience)', async () => {
    const { db, writes } = fakeDb(seed());
    await expectServiceError(
      updateBroadcastDraft(ctxFor(db), {
        id: SCHED_A,
        patch: { audience: { type: 'all' } },
      }),
      'staged_audience',
      409
    );
    expect(writes).toHaveLength(0);
  });

  it('rascunho com lista triada: audiência não muda (409 staged_audience)', async () => {
    const { db } = fakeDb(seed());
    await expectServiceError(
      updateBroadcastDraft(ctxFor(db), {
        id: STAGED_A,
        patch: { audience: { type: 'all' } },
      }),
      'staged_audience',
      409
    );
  });

  it('enviado é 409 invalid_state; outra conta é 404', async () => {
    const { db, tables } = fakeDb(seed());
    await expectServiceError(
      updateBroadcastDraft(ctxFor(db), { id: SENT_A, patch: { name: 'x' } }),
      'invalid_state',
      409
    );
    await expectServiceError(
      updateBroadcastDraft(ctxFor(db), { id: DRAFT_B, patch: { name: 'x' } }),
      'not_found',
      404
    );
    expect(rowOf(tables, DRAFT_B)!.name).toBe('Rascunho B');
  });

  it('variante de A/B: 409 com o motivo', async () => {
    const { db } = fakeDb(seed());
    const errA = await expectServiceError(
      updateBroadcastDraft(ctxFor(db), { id: AB_A, patch: { name: 'x' } }),
      'invalid_state',
      409
    );
    expect(errA.details).toMatchObject({ reason: 'ab_test' });
    const errB = await expectServiceError(
      updateBroadcastDraft(ctxFor(db), { id: AB_B, patch: { name: 'x' } }),
      'invalid_state',
      409
    );
    expect(errB.details).toMatchObject({ reason: 'ab_variant' });
  });

  it('cron reivindicou o agendado no meio: nada muda e a resposta é 409', async () => {
    const { db, tables } = fakeDb(seed());
    // A troca de template num agendado passa pelo preflight: é ali que o
    // cron "entra" e assume a linha.
    assertAccountCanBroadcast.mockImplementationOnce(async () => {
      await cronClaim(db, SCHED_A);
    });
    const err = await expectServiceError(
      updateBroadcastDraft(ctxFor(db), {
        id: SCHED_A,
        patch: { templateName: 'promo', name: 'Tarde demais' },
      }),
      'invalid_state',
      409
    );
    expect(err.details).toEqual({ status: 'sending' });
    expect(rowOf(tables, SCHED_A)!.name).toBe('Agendado A');
  });

  it('dry run não grava', async () => {
    const { db, writes } = fakeDb(seed());
    const out = await updateBroadcastDraft(ctxFor(db, { dryRun: true }), {
      id: DRAFT_A,
      patch: { name: 'Simulado' },
    });
    expect(out.dryRun).toBe(true);
    expect(writes).toHaveLength(0);
  });
});

describe('deleteBroadcastDraft (M-10)', () => {
  it('apaga o rascunho e registra broadcast.deleted', async () => {
    const { db, tables } = fakeDb(seed());
    const out = await deleteBroadcastDraft(ctxFor(db), { id: DRAFT_A });
    expect(out).toEqual({
      dryRun: false,
      value: { id: DRAFT_A, deleted: true },
    });
    expect(rowOf(tables, DRAFT_A)).toBeUndefined();
    expect(recordActivity).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ action: 'broadcast.deleted' })
    );
  });

  it('agendado e enviado não se apagam (409)', async () => {
    const { db, tables } = fakeDb(seed());
    await expectServiceError(
      deleteBroadcastDraft(ctxFor(db), { id: SCHED_A }),
      'invalid_state',
      409
    );
    await expectServiceError(
      deleteBroadcastDraft(ctxFor(db), { id: SENT_A }),
      'invalid_state',
      409
    );
    expect(rowOf(tables, SCHED_A)).toBeDefined();
    expect(rowOf(tables, SENT_A)).toBeDefined();
  });

  it('rascunho de outra conta é 404 e continua lá', async () => {
    const { db, tables } = fakeDb(seed());
    await expectServiceError(
      deleteBroadcastDraft(ctxFor(db), { id: DRAFT_B }),
      'not_found',
      404
    );
    expect(rowOf(tables, DRAFT_B)).toBeDefined();
  });
});

describe('unscheduleBroadcast (M-10, P-10)', () => {
  it('Q-26: desagendou e a releitura falhou → devolve só o id, sem lançar', async () => {
    const fake = fakeDb(seed());
    breakRereadOf(fake, 'broadcasts');
    const out = await unscheduleBroadcast(ctxFor(fake.db), { id: SCHED_A });
    expect(out).toEqual(new WrittenRef(SCHED_A));
    expect(rowOf(fake.tables, SCHED_A)!.status).toBe('draft');
  });

  it('volta para rascunho limpando hora, fuso e override', async () => {
    const { db, tables } = fakeDb(seed());
    const row = await unscheduleBroadcast(ctxFor(db), { id: SCHED_A });
    expect((row as { status?: string }).status).toBe('draft');
    expect(rowOf(tables, SCHED_A)).toMatchObject({
      status: 'draft',
      scheduled_at: null,
      scheduled_timezone: null,
      window_override: false,
    });
    expect(logBroadcastAudit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        event: 'canceled',
        accountId: A,
        actorUserId: null,
        actor: { kind: 'api', keyId: 'key-1', keyName: 'Zapier' },
        details: expect.objectContaining({
          reason: 'unscheduled',
          via: 'api',
          api_key_id: 'key-1',
        }),
      })
    );
  });

  it('rascunho e enviado: 409 invalid_state', async () => {
    const { db } = fakeDb(seed());
    await expectServiceError(
      unscheduleBroadcast(ctxFor(db), { id: DRAFT_A }),
      'invalid_state',
      409
    );
    await expectServiceError(
      unscheduleBroadcast(ctxFor(db), { id: SENT_A }),
      'invalid_state',
      409
    );
  });

  it('agendado de outra conta é 404 e continua agendado', async () => {
    const seeded = seed();
    seeded.broadcasts.push(
      broadcast({
        id: '99999999-9999-4999-8999-999999999999',
        account_id: B,
        status: 'scheduled',
        scheduled_at: '2026-12-08T15:00:00.000Z',
      })
    );
    const { db, tables } = fakeDb(seeded);
    await expectServiceError(
      unscheduleBroadcast(ctxFor(db), {
        id: '99999999-9999-4999-8999-999999999999',
      }),
      'not_found',
      404
    );
    expect(rowOf(tables, '99999999-9999-4999-8999-999999999999')!.status).toBe(
      'scheduled'
    );
  });

  describe('corrida com o claim do cron', () => {
    it('cron primeiro: o cancel perde com 409 e status "sending"', async () => {
      const { db, tables } = fakeDb(seed());
      expect(await cronClaim(db, SCHED_A)).toBe(true);
      const err = await expectServiceError(
        unscheduleBroadcast(ctxFor(db), { id: SCHED_A }),
        'invalid_state',
        409
      );
      expect(err.details).toEqual({ status: 'sending' });
      expect(rowOf(tables, SCHED_A)!.status).toBe('sending');
      expect(logBroadcastAudit).not.toHaveBeenCalled();
    });

    it('cancel primeiro: o claim do cron não casa e nada sai', async () => {
      const { db, tables } = fakeDb(seed());
      await unscheduleBroadcast(ctxFor(db), { id: SCHED_A });
      expect(await cronClaim(db, SCHED_A)).toBe(false);
      expect(rowOf(tables, SCHED_A)!.status).toBe('draft');
    });

    it('cron entre a leitura e o UPDATE do cancel: só um vence', async () => {
      const { db: inner, tables } = fakeDb(seed());
      // O cancel já leu `scheduled`; antes do UPDATE dele, o cron assume.
      let raced = false;
      const db = {
        from(table: string) {
          const chain = inner.from(table) as unknown as {
            update: (v: unknown) => unknown;
          };
          if (table === 'broadcasts' && !raced) {
            const update = chain.update;
            chain.update = (v: unknown) => {
              raced = true;
              void cronClaim(inner, SCHED_A);
              return update(v);
            };
          }
          return chain;
        },
        rpc: inner.rpc,
      } as unknown as SupabaseClient;

      const err = await expectServiceError(
        unscheduleBroadcast(ctxFor(db), { id: SCHED_A }),
        'invalid_state',
        409
      );
      expect(raced).toBe(true);
      expect(err.details).toEqual({ status: 'sending' });
      expect(rowOf(tables, SCHED_A)).toMatchObject({
        status: 'sending',
        scheduled_at: '2026-12-08T15:00:00.000Z',
      });
    });
  });

  it('A/B: desagenda a A e leva a B junto; o cron não pega nenhuma', async () => {
    const { db, tables, writes } = fakeDb(seed());
    await unscheduleBroadcast(ctxFor(db), { id: AB_A });
    const updates = writes.filter((w) => w.op === 'update');
    // A primeiro, depois a B pelo parent.
    expect(updates[0].filters).toContainEqual({
      op: 'eq',
      column: 'id',
      value: AB_A,
    });
    expect(updates[1].filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'parent_broadcast_id', value: AB_A },
        { op: 'eq', column: 'account_id', value: A },
        { op: 'eq', column: 'status', value: 'scheduled' },
      ])
    );
    expect(rowOf(tables, AB_A)!.status).toBe('draft');
    expect(rowOf(tables, AB_B)).toMatchObject({
      status: 'draft',
      scheduled_at: null,
    });
    expect(await cronClaim(db, AB_A)).toBe(false);
    expect(await cronClaim(db, AB_B)).toBe(false);
  });

  it('A/B: a variante B sozinha é 409 ab_variant', async () => {
    const { db } = fakeDb(seed());
    const err = await expectServiceError(
      unscheduleBroadcast(ctxFor(db), { id: AB_B }),
      'invalid_state',
      409
    );
    expect(err.details).toMatchObject({ reason: 'ab_variant' });
  });
});

describe('scheduleBroadcastDraft', () => {
  const tz = 'America/Sao_Paulo';

  it('agenda o rascunho pelo caminho do painel (adoção)', async () => {
    const { db, tables } = fakeDb(seed());
    const out = await scheduleBroadcastDraft(ctxFor(db), {
      id: DRAFT_A,
      scheduledAt: TUESDAY_NOON,
      timeZone: tz,
      windowOverride: false,
    });
    expect(out.dryRun ? null : (out.value as BroadcastRow).status).toBe(
      'scheduled'
    );
    expect(scheduleDashboardBroadcast).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        accountId: A,
        userId: 'owner-a',
        adoptBroadcastId: DRAFT_A,
        input: expect.objectContaining({
          audience: expect.objectContaining({ type: 'tags' }),
        }),
      })
    );
    expect(rowOf(tables, DRAFT_A)).toMatchObject({
      status: 'scheduled',
      scheduled_at: TUESDAY_NOON.toISOString(),
    });
    expect(logBroadcastAudit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ event: 'scheduled', broadcastId: DRAFT_A })
    );
  });

  it('Q-22: agendou e a releitura falhou → devolve só o id, sem lançar', async () => {
    const fake = fakeDb(seed());
    breakRereadOf(fake, 'broadcasts');
    const out = await scheduleBroadcastDraft(ctxFor(fake.db), {
      id: DRAFT_A,
      scheduledAt: TUESDAY_NOON,
      timeZone: tz,
      windowOverride: false,
    });
    expect(out).toEqual({ dryRun: false, value: new WrittenRef(DRAFT_A) });
    expect(rowOf(fake.tables, DRAFT_A)!.status).toBe('scheduled');
  });

  it('fora da janela: 409 outside_send_window com sugestão e trilha', async () => {
    const { db, tables } = fakeDb(seed());
    const err = await expectServiceError(
      scheduleBroadcastDraft(ctxFor(db), {
        id: DRAFT_A,
        scheduledAt: SUNDAY_NOON,
        timeZone: tz,
        windowOverride: false,
      }),
      'outside_send_window',
      409
    );
    expect(err.details).toMatchObject({ time_zone: tz });
    expect(
      new Date(String(err.details?.suggested_at)).getTime()
    ).toBeGreaterThan(SUNDAY_NOON.getTime());
    expect(logBroadcastAudit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ event: 'blocked_window' })
    );
    expect(scheduleDashboardBroadcast).not.toHaveBeenCalled();
    expect(rowOf(tables, DRAFT_A)!.status).toBe('draft');
  });

  it('fora da janela com window_override: agenda', async () => {
    const { db, tables } = fakeDb(seed());
    await scheduleBroadcastDraft(ctxFor(db), {
      id: DRAFT_A,
      scheduledAt: SUNDAY_NOON,
      timeZone: tz,
      windowOverride: true,
    });
    expect(rowOf(tables, DRAFT_A)).toMatchObject({
      status: 'scheduled',
      window_override: true,
    });
  });

  it('dry run confere e não agenda', async () => {
    const { db, writes } = fakeDb(seed());
    const out = await scheduleBroadcastDraft(ctxFor(db, { dryRun: true }), {
      id: DRAFT_A,
      scheduledAt: TUESDAY_NOON,
      timeZone: tz,
      windowOverride: false,
    });
    expect(out).toEqual({
      dryRun: true,
      wouldWrite: expect.objectContaining({
        broadcast_id: DRAFT_A,
        status: 'scheduled',
        channel_id: 'ch-a',
      }),
    });
    expect(writes).toHaveLength(0);
    expect(scheduleDashboardBroadcast).not.toHaveBeenCalled();
    expect(logBroadcastAudit).not.toHaveBeenCalled();
  });

  it('hora no passado ou longe demais: 400', async () => {
    const { db } = fakeDb(seed());
    await expectServiceError(
      scheduleBroadcastDraft(ctxFor(db), {
        id: DRAFT_A,
        scheduledAt: new Date(NOW.getTime() + 10_000),
        timeZone: tz,
        windowOverride: false,
      }),
      'schedule_in_past',
      400
    );
    await expectServiceError(
      scheduleBroadcastDraft(ctxFor(db), {
        id: DRAFT_A,
        scheduledAt: new Date(NOW.getTime() + 91 * 24 * 3600 * 1000),
        timeZone: tz,
        windowOverride: false,
      }),
      'schedule_too_far',
      400
    );
  });

  it('já agendado: 409; outra conta: 404; sem audiência: 409 no_audience', async () => {
    const { db } = fakeDb(seed());
    const input = {
      scheduledAt: TUESDAY_NOON,
      timeZone: tz,
      windowOverride: false,
    };
    await expectServiceError(
      scheduleBroadcastDraft(ctxFor(db), { id: SCHED_A, ...input }),
      'invalid_state',
      409
    );
    await expectServiceError(
      scheduleBroadcastDraft(ctxFor(db), { id: DRAFT_B, ...input }),
      'not_found',
      404
    );
    const err = await expectServiceError(
      scheduleBroadcastDraft(ctxFor(db), { id: NOAUD_A, ...input }),
      'invalid_state',
      409
    );
    expect(err.details).toMatchObject({ reason: 'no_audience' });
    expect(scheduleDashboardBroadcast).not.toHaveBeenCalled();
  });

  it('rascunho com lista triada agenda como staged da própria linha', async () => {
    const { db } = fakeDb(seed());
    await scheduleBroadcastDraft(ctxFor(db), {
      id: STAGED_A,
      scheduledAt: TUESDAY_NOON,
      timeZone: tz,
      windowOverride: false,
    });
    expect(scheduleDashboardBroadcast).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        input: expect.objectContaining({
          audience: { type: 'staged', draftId: STAGED_A },
        }),
      })
    );
  });
});

describe('sendBroadcastDraft', () => {
  const input = { timeZone: 'America/Sao_Paulo', windowOverride: false };

  it('lança o rascunho pelo caminho do painel e registra a trilha', async () => {
    const { db, tables } = fakeDb(seed());
    const out = await sendBroadcastDraft(ctxFor(db), { id: DRAFT_A, ...input });
    expect(out.dryRun ? null : out.value.summary).toEqual({
      broadcast_id: DRAFT_A,
      status: 'sending',
      channel_id: 'ch-a',
      total_recipients: 2,
      accepted: 2,
      rejected: 0,
      excluded_opted_out: 1,
      excluded_invalid_whatsapp: 0,
    });
    expect(planDashboardBroadcast).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        accountId: A,
        batchLimit: 1000,
        adoptBroadcastId: DRAFT_A,
        canCreateTags: false,
      })
    );
    expect(rowOf(tables, DRAFT_A)!.status).toBe('sending');
    expect(logBroadcastAudit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ event: 'dispatched', broadcastId: DRAFT_A })
    );
  });

  it('duas chamadas ao mesmo rascunho: só uma envia, a outra é 409', async () => {
    const { db } = fakeDb(seed());
    const results = await Promise.allSettled([
      sendBroadcastDraft(ctxFor(db), { id: DRAFT_A, ...input }),
      sendBroadcastDraft(ctxFor(db), { id: DRAFT_A, ...input }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected'
    );
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0].reason).toBeInstanceOf(ServiceError);
    expect((failed[0].reason as ServiceError).code).toBe('invalid_state');
    expect(
      logBroadcastAudit.mock.calls.filter(
        (c) => (c[1] as { event: string }).event === 'dispatched'
      )
    ).toHaveLength(1);
  });

  it('agendado não se envia por aqui (P-12)', async () => {
    const { db, tables } = fakeDb(seed());
    const err = await expectServiceError(
      sendBroadcastDraft(ctxFor(db), { id: SCHED_A, ...input }),
      'invalid_state',
      409
    );
    expect(err.details).toEqual({ status: 'scheduled' });
    expect(planDashboardBroadcast).not.toHaveBeenCalled();
    expect(rowOf(tables, SCHED_A)!.status).toBe('scheduled');
  });

  it('rascunho de outra conta é 404 e nada sai', async () => {
    const { db, tables } = fakeDb(seed());
    await expectServiceError(
      sendBroadcastDraft(ctxFor(db), { id: DRAFT_B, ...input }),
      'not_found',
      404
    );
    expect(planDashboardBroadcast).not.toHaveBeenCalled();
    expect(rowOf(tables, DRAFT_B)!.status).toBe('draft');
  });

  it('cota de 24 h da Meta: 409 messaging_limit_exceeded (P-25)', async () => {
    const { db } = fakeDb(seed());
    planDashboardBroadcast.mockRejectedValueOnce(
      new BroadcastError('quota_exceeded', 'tier', 409)
    );
    await expectServiceError(
      sendBroadcastDraft(ctxFor(db), { id: DRAFT_A, ...input }),
      'messaging_limit_exceeded',
      409
    );
  });

  it('fora da janela: 409 sem lançar; com override: lança', async () => {
    vi.setSystemTime(SUNDAY_NOON);
    const { db, tables } = fakeDb(seed());
    await expectServiceError(
      sendBroadcastDraft(ctxFor(db), { id: DRAFT_A, ...input }),
      'outside_send_window',
      409
    );
    expect(rowOf(tables, DRAFT_A)!.status).toBe('draft');
    await sendBroadcastDraft(ctxFor(db), {
      id: DRAFT_A,
      timeZone: 'America/Sao_Paulo',
      windowOverride: true,
    });
    expect(rowOf(tables, DRAFT_A)!.status).toBe('sending');
  });

  it('dry run estima e não grava', async () => {
    const { db, writes } = fakeDb(seed());
    const out = await sendBroadcastDraft(ctxFor(db, { dryRun: true }), {
      id: DRAFT_A,
      ...input,
    });
    expect(out).toEqual({
      dryRun: true,
      wouldWrite: {
        broadcast_id: DRAFT_A,
        status: 'sending',
        channel_id: 'ch-a',
        estimated_recipients: 10,
        batch_limit: 1000,
      },
    });
    expect(writes).toHaveLength(0);
    expect(planDashboardBroadcast).not.toHaveBeenCalled();
    expect(logBroadcastAudit).not.toHaveBeenCalled();
  });

  it('dry run acima do tier: 409 messaging_limit_exceeded', async () => {
    const { db } = fakeDb(seed());
    resolveAudienceContacts.mockResolvedValueOnce(contactsList(5000));
    await expectServiceError(
      sendBroadcastDraft(ctxFor(db, { dryRun: true }), {
        id: DRAFT_A,
        ...input,
      }),
      'messaging_limit_exceeded',
      409
    );
  });

  it('a estimativa é da conta: resolve escopado, nunca a contagem por RLS', async () => {
    // service_role não tem RLS: `estimateAudience` contaria todas as
    // contas. A estimativa resolve pela conta e desconta como o envio.
    const { db } = fakeDb(seed());
    resolveAudienceContacts.mockResolvedValueOnce([
      ...contactsList(3),
      ...contactsList(2, { opt_in_status: 'opted_out' }),
      ...contactsList(1, { whatsapp_status: 'invalid' }),
    ]);
    const out = await sendBroadcastDraft(ctxFor(db, { dryRun: true }), {
      id: DRAFT_A,
      ...input,
    });
    expect(out).toEqual({
      dryRun: true,
      wouldWrite: expect.objectContaining({ estimated_recipients: 3 }),
    });
    expect(resolveAudienceContacts).toHaveBeenLastCalledWith(
      db,
      expect.objectContaining({ accountId: A })
    );
    expect(estimateAudience).not.toHaveBeenCalled();
  });

  it('A/B e checar-antes-de-enviar não se lançam pela API', async () => {
    const seeded = seed();
    seeded.broadcasts.push(
      broadcast({
        id: '12121212-1212-4212-8212-121212121212',
        check_before_send: true,
      })
    );
    const { db } = fakeDb(seeded);
    const err = await expectServiceError(
      sendBroadcastDraft(ctxFor(db), {
        id: '12121212-1212-4212-8212-121212121212',
        ...input,
      }),
      'invalid_state',
      409
    );
    expect(err.details).toMatchObject({ reason: 'check_before_send' });
  });
});

// SPEC 090 Q-14 — `PATCH` entre a leitura do rascunho e a adoção no
// `send`/`schedule`. O serviço lê, confere e só então adota; sem a
// precondição de `updated_at`, a adoção regravaria os valores lidos antes
// e o envio sairia com a versão velha, embora o `PATCH` tenha dado 200.
describe('PATCH intercalado com send/schedule (Q-14)', () => {
  const input = { timeZone: 'America/Sao_Paulo', windowOverride: false };
  const READ_AT = '2026-12-07T14:00:00.000001+00:00';

  /** O gatilho `set_updated_at` da 001: todo UPDATE sobe `updated_at`. */
  function withUpdatedAtTrigger(db: SupabaseClient): SupabaseClient {
    let n = 0;
    const raw = db as unknown as {
      from: (t: string) => Record<string, unknown>;
      rpc: unknown;
    };
    return {
      rpc: raw.rpc,
      from: (t: string) => {
        const chain = raw.from(t);
        if (t !== 'broadcasts') return chain;
        const update = chain.update as (v: Row) => unknown;
        chain.update = (v: Row) =>
          update({
            ...v,
            updated_at: `2026-12-07T15:00:00.${String(++n).padStart(6, '0')}+00:00`,
          });
        return chain;
      },
    } as unknown as SupabaseClient;
  }

  function setup() {
    const seeded = seed();
    rowOf(seeded, DRAFT_A)!.updated_at = READ_AT;
    const fake = fakeDb(seeded);
    return { db: withUpdatedAtTrigger(fake.db), tables: fake.tables };
  }

  it('send: PATCH depois da leitura → 409 invalid_state, nada sai, o PATCH fica', async () => {
    const { db, tables } = setup();
    beforeAdopt.run = async () => {
      await updateBroadcastDraft(ctxFor(db), {
        id: DRAFT_A,
        patch: { name: 'Versão nova' },
      });
    };
    const err = await expectServiceError(
      sendBroadcastDraft(ctxFor(db), { id: DRAFT_A, ...input }),
      'invalid_state',
      409
    );
    expect(err.details).toEqual({ status: 'draft', reason: 'modified' });
    expect(planDashboardBroadcast).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ expectedUpdatedAt: READ_AT })
    );
    expect(rowOf(tables, DRAFT_A)).toMatchObject({
      status: 'draft',
      name: 'Versão nova',
    });
    expect(logBroadcastAudit).not.toHaveBeenCalledWith(
      db,
      expect.objectContaining({ event: 'dispatched' })
    );

    // Relendo e repetindo, sai a versão nova.
    beforeAdopt.run = null;
    const out = await sendBroadcastDraft(ctxFor(db), { id: DRAFT_A, ...input });
    expect(out.dryRun).toBe(false);
    expect(planDashboardBroadcast).toHaveBeenLastCalledWith(
      db,
      expect.objectContaining({
        input: expect.objectContaining({ name: 'Versão nova' }),
      })
    );
    expect(rowOf(tables, DRAFT_A)?.status).toBe('sending');
  });

  it('send: PATCH depois da adoção → o PATCH é que dá 409 (já saiu)', async () => {
    const { db, tables } = setup();
    await sendBroadcastDraft(ctxFor(db), { id: DRAFT_A, ...input });
    await expectServiceError(
      updateBroadcastDraft(ctxFor(db), {
        id: DRAFT_A,
        patch: { name: 'Tarde demais' },
      }),
      'invalid_state',
      409
    );
    expect(rowOf(tables, DRAFT_A)).toMatchObject({
      status: 'sending',
      name: 'Rascunho A',
    });
  });

  it('schedule: PATCH depois da leitura → 409 invalid_state, continua rascunho', async () => {
    const { db, tables } = setup();
    beforeAdopt.run = async () => {
      await updateBroadcastDraft(ctxFor(db), {
        id: DRAFT_A,
        patch: { name: 'Versão nova' },
      });
    };
    const err = await expectServiceError(
      scheduleBroadcastDraft(ctxFor(db), {
        id: DRAFT_A,
        scheduledAt: TUESDAY_NOON,
        ...input,
      }),
      'invalid_state',
      409
    );
    expect(err.details).toEqual({ status: 'draft', reason: 'modified' });
    expect(rowOf(tables, DRAFT_A)).toMatchObject({
      status: 'draft',
      name: 'Versão nova',
      scheduled_at: null,
    });
  });

  it('schedule: PATCH depois da adoção edita o agendado (o cron lê a versão nova)', async () => {
    const { db, tables } = setup();
    await scheduleBroadcastDraft(ctxFor(db), {
      id: DRAFT_A,
      scheduledAt: TUESDAY_NOON,
      ...input,
    });
    await updateBroadcastDraft(ctxFor(db), {
      id: DRAFT_A,
      patch: { name: 'Versão nova' },
    });
    expect(rowOf(tables, DRAFT_A)).toMatchObject({
      status: 'scheduled',
      name: 'Versão nova',
    });
  });
});
