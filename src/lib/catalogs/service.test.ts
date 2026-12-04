import { describe, expect, it } from 'vitest';

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { ServiceError, type ServiceCtx } from '@/lib/service/types';

import {
  listCustomFields,
  listMembers,
  listPipelines,
  listTags,
  listTemplates,
} from './service';

// SPEC 090 F2 (§4.7): os catálogos com o cliente service_role da API,
// num banco em memória com DUAS contas — nada da conta B pode aparecer.

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const CH_CLOUD = 'aaaaaaaa-7777-4000-8000-000000000001';
const CH_QR = 'aaaaaaaa-7777-4000-8000-000000000002';
const CH_B = 'bbbbbbbb-7777-4000-8000-000000000003';

function template(id: string, extra: Row): Row {
  return {
    id,
    account_id: A,
    name: id,
    language: 'pt_BR',
    category: 'Marketing',
    status: 'APPROVED',
    waba_id: 'waba-1',
    header_type: null,
    header_content: null,
    body_text: 'Oi {{1}}',
    footer_text: null,
    buttons: null,
    ...extra,
  };
}

function seed(): Record<string, Row[]> {
  return {
    channels: [
      { id: CH_CLOUD, account_id: A, type: 'whatsapp_cloud' },
      { id: CH_QR, account_id: A, type: 'whatsapp_qr' },
      { id: CH_B, account_id: B, type: 'whatsapp_cloud' },
    ],
    whatsapp_config: [
      { account_id: A, channel_id: CH_CLOUD, waba_id: 'waba-1' },
      { account_id: B, channel_id: CH_B, waba_id: 'waba-b' },
    ],
    message_templates: [
      template('t_ok', { header_type: 'text', header_content: 'Olá' }),
      template('t_other_waba', { waba_id: 'waba-2' }),
      template('t_legacy', { waba_id: null }),
      template('t_pending', { status: 'PENDING' }),
      template('t_b', { account_id: B, waba_id: 'waba-b' }),
    ],
    tags: [
      { id: 'tag-a', account_id: A, name: 'VIP', color: '#f00', user_id: 'u' },
      { id: 'tag-b', account_id: B, name: 'B', color: '#00f' },
    ],
    custom_fields: [
      {
        id: 'f-a',
        account_id: A,
        field_name: 'Plano',
        field_type: 'select',
        field_options: { options: ['Ouro'] },
      },
      { id: 'f-b', account_id: B, field_name: 'X', field_type: 'text' },
    ],
    pipelines: [
      {
        id: 'p-a',
        account_id: A,
        name: 'Vendas',
        created_at: '2026-01-01',
        pipeline_stages: [
          { id: 's2', name: 'Proposta', position: 2, color: '#0f0' },
          { id: 's1', name: 'Novo', position: 1, color: null },
        ],
      },
      { id: 'p-b', account_id: B, name: 'B', pipeline_stages: [] },
    ],
    profiles: [
      {
        user_id: 'u-owner',
        account_id: A,
        full_name: 'Dona',
        email: 'dona@x.com',
        account_role: 'owner',
      },
      {
        user_id: 'u-agent',
        account_id: A,
        full_name: ' ',
        email: 'ag@x.com',
        account_role: 'agent',
      },
      {
        user_id: 'u-viewer',
        account_id: A,
        full_name: 'Só vê',
        email: 'v@x.com',
        account_role: 'viewer',
      },
      {
        user_id: 'u-b',
        account_id: B,
        full_name: 'Outro',
        email: 'b@x.com',
        account_role: 'admin',
      },
    ],
  };
}

function setup() {
  const fake = fakeDb(seed());
  const ctx: ServiceCtx = {
    db: fake.db,
    accountId: A,
    actor: {
      kind: 'api',
      apiKeyId: 'k',
      apiKeyName: 'Zapier',
      auditUserId: '',
    },
  };
  return { ...fake, ctx };
}

describe('listTemplates', () => {
  it('returns only APPROVED templates of the account', async () => {
    const { ctx } = setup();
    const names = (await listTemplates(ctx)).map((t) => t.name).sort();
    expect(names).toEqual(['t_legacy', 't_ok', 't_other_waba']);
  });

  it('with channel_id, keeps the channel WABA plus legacy rows', async () => {
    const { ctx } = setup();
    const out = await listTemplates(ctx, { channelId: CH_CLOUD });
    expect(out.map((t) => t.name).sort()).toEqual(['t_legacy', 't_ok']);
    expect(out.find((t) => t.name === 't_ok')).toMatchObject({
      header_type: 'text',
      header_text: 'Olá',
      buttons: [],
      waba_id: 'waba-1',
    });
  });

  it('a QR Code channel sends no Meta template: empty list', async () => {
    const { ctx } = setup();
    expect(await listTemplates(ctx, { channelId: CH_QR })).toEqual([]);
  });

  it("another account's channel, or a malformed id, is 400", async () => {
    const { ctx } = setup();
    for (const channelId of [CH_B, 'abc']) {
      const err = await listTemplates(ctx, { channelId }).catch((e) => e);
      expect(err).toBeInstanceOf(ServiceError);
      expect(err).toMatchObject({ code: 'bad_request', status: 400 });
    }
  });
});

describe('the other catalogues', () => {
  it('tags and custom fields stay inside the account', async () => {
    const { ctx } = setup();
    expect(await listTags(ctx)).toEqual([
      { id: 'tag-a', name: 'VIP', color: '#f00' },
    ]);
    expect(await listCustomFields(ctx)).toEqual([
      {
        id: 'f-a',
        name: 'Plano',
        type: 'select',
        options: { options: ['Ouro'] },
      },
    ]);
  });

  it('pipelines come with their stages ordered by position', async () => {
    const { ctx } = setup();
    expect(await listPipelines(ctx)).toEqual([
      {
        id: 'p-a',
        name: 'Vendas',
        stages: [
          { id: 's1', name: 'Novo', position: 1, color: null },
          { id: 's2', name: 'Proposta', position: 2, color: '#0f0' },
        ],
      },
    ]);
  });

  it('members: only assignable roles of the account, never the e-mail', async () => {
    const { ctx } = setup();
    const out = await listMembers(ctx);
    expect(out).toEqual([
      { user_id: 'u-owner', name: 'Dona', role: 'owner' },
      { user_id: 'u-agent', name: null, role: 'agent' },
    ]);
    expect(JSON.stringify(out)).not.toContain('@');
  });
});
