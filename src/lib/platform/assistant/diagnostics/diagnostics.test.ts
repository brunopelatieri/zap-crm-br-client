import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const plan = vi.hoisted(() => ({ getAccountPlan: vi.fn() }));
vi.mock('@/lib/plans/account-plan', () => plan);
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: () => {
    throw new Error('diagnostics must never use the service role');
  },
}));

import { assistantFakeDb, type Row } from '../test-fake-db';
import { getRecentAutomationFailures } from './automation-failures';
import { getRecentBroadcastFailures } from './broadcast-failures';
import { getChannelsStatus } from './channels';
import { getPlanAndUsage } from './plan-and-usage';
import { getSchedulerStatus } from './scheduler';
import { getTemplatesStatus } from './templates';

const NOW = new Date('2026-12-09T15:00:00.000Z');
const A = 'acct-a';
const B = 'acct-b';
const PHONE = '+55 11 98765-4321';
const EMAIL = 'cliente.final@exemplo.com';
const CPF = '529.982.247-25';
const PII = `${PHONE} ${EMAIL} ${CPF}`;
const ago = (min: number) =>
  new Date(NOW.getTime() - min * 60_000).toISOString();
const ahead = (min: number) =>
  new Date(NOW.getTime() + min * 60_000).toISOString();

function seed(): Record<string, Row[]> {
  const rows: Record<string, Row[]> = {
    channels: [],
    message_templates: [],
    broadcasts: [],
    broadcast_recipients: [],
    automations: [],
    automation_logs: [],
  };
  for (const acct of [A, B]) {
    const tag = acct === A ? 'A' : 'B';
    rows.channels.push({
      id: `ch-${tag}`,
      account_id: acct,
      type: 'whatsapp_cloud',
      name: `Vendas ${tag} ${PHONE}`,
      identifier: '+5511987654321',
      status: 'error',
      status_detail: `Token expirado para ${PII}`,
      is_default: true,
      connected_at: ago(5000),
      last_seen_at: ago(90),
      created_at: ago(9000),
    });
    rows.message_templates.push(
      {
        account_id: acct,
        name: `promo_${tag}`,
        status: 'REJECTED',
        category: 'MARKETING',
        language: 'pt_BR',
        rejection_reason: `INVALID_FORMAT ${PII}`,
        body_text: `Olá ${PII}`,
        updated_at: ago(10),
      },
      {
        account_id: acct,
        name: `boas_vindas_${tag}`,
        status: 'APPROVED',
        category: 'UTILITY',
        language: 'pt_BR',
        rejection_reason: null,
        body_text: 'Oi',
        updated_at: ago(20),
      }
    );
    rows.broadcasts.push(
      {
        id: `bc-overdue-${tag}`,
        account_id: acct,
        name: `Black Friday ${tag}`,
        status: 'scheduled',
        scheduled_at: ago(45),
        updated_at: ago(60),
        created_at: ago(120),
      },
      {
        id: `bc-next-${tag}`,
        account_id: acct,
        name: `Natal ${tag}`,
        status: 'scheduled',
        scheduled_at: ahead(30),
        updated_at: ago(60),
        created_at: ago(120),
      },
      {
        id: `bc-fail-${tag}`,
        account_id: acct,
        name: `Campanha ${tag}`,
        status: 'sent',
        scheduled_at: null,
        updated_at: ago(60),
        created_at: ago(600),
        total_recipients: 3,
        sent_count: 3,
        delivered_count: 1,
        failed_count: 2,
      }
    );
    rows.broadcast_recipients.push(
      {
        broadcast_id: `bc-fail-${tag}`,
        contact_id: `contact-${tag}`,
        status: 'failed',
        error_message: `131026 undeliverable to ${PHONE}`,
      },
      {
        broadcast_id: `bc-fail-${tag}`,
        contact_id: `contact-${tag}-2`,
        status: 'failed',
        error_message: `131026 undeliverable to ${PHONE}`,
      }
    );
    rows.automations.push({
      id: `auto-${tag}`,
      account_id: acct,
      name: `Boas-vindas ${tag}`,
      trigger_type: 'time_based',
      is_active: true,
    });
    rows.automation_logs.push({
      automation_id: `auto-${tag}`,
      account_id: acct,
      contact_id: `contact-${tag}`,
      status: 'failed',
      trigger_event: 'time_based',
      error_message: `Falha ao enviar para ${EMAIL}`,
      steps_executed: [{ body: PII }],
      created_at: ago(30),
    });
  }
  return rows;
}

/** O JSON do resultado não pode ter dado pessoal nem nada da conta B. */
function expectClean(result: unknown) {
  const json = JSON.stringify(result);
  expect(json).not.toMatch(/98765|987654321/);
  expect(json).not.toContain(EMAIL);
  expect(json).not.toMatch(/529\.982|52998224725/);
  expect(json).not.toMatch(/contact-|ch-A|ch-B|bc-|auto-A|auto-B/);
  expect(json).not.toMatch(/\bB\b"|_B"| B"/);
}

let fake: ReturnType<typeof assistantFakeDb>;
beforeEach(() => {
  fake = assistantFakeDb(seed());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const ctx = () => ({ db: fake.db, accountId: A, now: NOW });

/** Toda consulta a tabela com conta filtrou pela conta da sessão. */
function expectScopedToA() {
  for (const call of fake.calls) {
    if (call.table === 'broadcast_recipients') continue; // filtrada pelo id do disparo da conta A
    expect(
      call.filters.some(
        (f) => f.op === 'eq' && f.column === 'account_id' && f.value === A
      ),
      `${call.table} sem filtro account_id`
    ).toBe(true);
  }
}

describe('get_channels_status', () => {
  it('estado, padrão e detalhe mascarado ≤ 120; nunca telefone nem nome', async () => {
    const out = await getChannelsStatus(ctx());
    expect(out.total).toBe(1);
    const [ch] = out.channels as Record<string, unknown>[];
    expect(Object.keys(ch).sort()).toEqual(
      [
        'channel',
        'connected',
        'is_default',
        'minutes_since_last_seen',
        'status',
        'status_detail',
        'type',
      ].sort()
    );
    expect(ch.minutes_since_last_seen).toBe(90);
    expect((ch.status_detail as string).length).toBeLessThanOrEqual(120);
    expect(JSON.stringify(out)).not.toContain('Vendas');
    expectClean(out);
    expectScopedToA();
  });
});

describe('get_templates_status', () => {
  it('contagens e não aprovados com motivo mascarado; nunca o corpo', async () => {
    const out = await getTemplatesStatus(ctx());
    expect(out.by_status).toEqual({ REJECTED: 1, APPROVED: 1 });
    expect(out.not_approved).toEqual([
      expect.objectContaining({ name: 'promo_A', status: 'REJECTED' }),
    ]);
    expect(JSON.stringify(out)).not.toContain('Olá');
    expectClean(out);
    expectScopedToA();
  });
});

describe('get_scheduler_status', () => {
  it('acusa o disparo vencido e o próximo, só da conta', async () => {
    const out = await getSchedulerStatus(ctx());
    expect(out).toMatchObject({
      verdict: 'overdue_items',
      overdue_scheduled_broadcasts: 1,
      oldest_overdue_minutes: 45,
      upcoming_scheduled_broadcasts: 1,
      minutes_to_next_broadcast: 30,
      active_time_based_automations: 1,
    });
    expectClean(out);
    expectScopedToA();
  });

  it('nada vencido = ok', async () => {
    fake = assistantFakeDb({ broadcasts: [], automations: [] });
    const out = await getSchedulerStatus(ctx());
    expect(out.verdict).toBe('ok');
  });
});

describe('get_recent_broadcast_failures', () => {
  it('contadores e erros agregados mascarados; nunca contato', async () => {
    const out = await getRecentBroadcastFailures(ctx());
    const list = out.broadcasts as Record<string, unknown>[];
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'Campanha A', failed: 2 });
    expect(list[0].top_errors).toEqual([
      { message: expect.stringContaining('131026'), count: 2 },
    ]);
    expectClean(out);
    expectScopedToA();
  });
});

describe('get_recent_automation_failures', () => {
  it('nome, gatilho e erro mascarado; nunca contato nem passos', async () => {
    const out = await getRecentAutomationFailures(ctx());
    const [f] = out.failures as Record<string, unknown>[];
    expect(Object.keys(f).sort()).toEqual(
      ['automation', 'created_at', 'error', 'status', 'trigger'].sort()
    );
    expect(f).toMatchObject({
      automation: 'Boas-vindas A',
      status: 'failed',
      trigger: 'time_based',
    });
    expectClean(out);
    expectScopedToA();
  });
});

describe('get_plan_and_usage', () => {
  it('lê pelo cliente da sessão e nunca devolve preço, nota nem pagamento', async () => {
    plan.getAccountPlan.mockResolvedValue({
      quotasEnforced: true,
      plan: {
        code: 'pro',
        name: 'Profissional',
        priceCents: 9900,
        features: { ai_enabled: true },
        limits: {},
      },
      accountPlan: {
        status: 'active',
        billingCycle: 'monthly',
        trialEndsAt: null,
        currentPeriodEnd: '2027-01-01T00:00:00Z',
        graceUntil: null,
        cancelAtPeriodEnd: false,
        limitOverrides: { forms_enabled: true },
        note: `nota interna ${EMAIL}`,
        lastPaymentRef: 'pix-123',
        externalBillingRef: 'ext-9',
      },
      usage: {
        buckets: [{ key: 'contacts', used: 10, limit: 100, status: 'ok' }],
      },
    });
    const out = await getPlanAndUsage(ctx());
    expect(plan.getAccountPlan).toHaveBeenCalledWith(A, fake.db);
    expect(out.plan).toEqual({ code: 'pro', name: 'Profissional' });
    expect((out.features as Record<string, boolean>).forms_enabled).toBe(true);
    const json = JSON.stringify(out);
    expect(json).not.toMatch(/9900|pix-123|ext-9|nota interna/);
    expectClean(out);
  });
});

describe('isolamento estático', () => {
  it('nenhum arquivo de diagnóstico importa o service role', () => {
    const dir = join(process.cwd(), 'src/lib/platform/assistant/diagnostics');
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
      const src = readFileSync(join(dir, file), 'utf8');
      const imports = src
        .split('\n')
        .filter(
          (l) =>
            /^\s*(import|export)\b.*from\s+['"]/.test(l) ||
            /from\s+['"]/.test(l)
        )
        .join('\n');
      expect(imports, file).not.toMatch(
        /supabase\/admin|admin-client|\/config['"]/
      );
      // Nenhuma chamada ao cliente de service role no código.
      expect(src.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ''), file).not.toMatch(
        /supabaseAdmin\s*\(/
      );
    }
  });
});
