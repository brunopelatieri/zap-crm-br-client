import { describe, expect, it } from 'vitest';

import {
  parseScreenContext,
  type ScreenModule,
  type ScreenRoute,
} from './catalog';
import { createScreenRegistry, type ScreenFacts } from './client';
import {
  automationFacts,
  broadcastFacts,
  cloudDetailFacts,
  cloudListFacts,
  flowEditorFacts,
  flowRunsFacts,
  qrFacts,
  templateFacts,
  topErrorCode,
} from './facts';

/** O que o servidor aceita destes fatos: tem de ser tudo o que saiu daqui. */
function accepted(
  module_: Exclude<ScreenModule, 'shell'>,
  route: ScreenRoute,
  facts: ScreenFacts
) {
  const registry = createScreenRegistry();
  registry.declare({ module: module_, facts });
  const sent = registry.payload({ pathname: route });
  const parsed = parseScreenContext(sent);
  expect(parsed?.facts).toEqual(sent?.facts);
  return parsed?.facts;
}

describe('canais', () => {
  const channels = [{ status: 'connected' }, { status: 'error' }];

  it('lista oficial', () => {
    expect(accepted('channels', '/settings', cloudListFacts(channels))).toEqual(
      {
        channel_type: 'whatsapp_cloud',
        view: 'list',
        channel_count: 2,
        not_connected: 1,
      }
    );
  });

  it('número oficial aberto', () => {
    const facts = cloudDetailFacts({
      channels,
      current: {
        status: 'error',
        is_default: false,
        registered_at: null,
        subscribed_apps_at: '2026-12-01T00:00:00Z',
      },
      checkReason: 'token_corrupted',
      sendState: 'payment_blocked',
    });
    expect(accepted('channels', '/settings', facts)).toEqual({
      channel_type: 'whatsapp_cloud',
      view: 'detail',
      channel_count: 2,
      not_connected: 1,
      connection_status: 'error',
      is_default: false,
      registered: false,
      webhook_subscribed: true,
      check_reason: 'token_corrupted',
      send_state: 'payment_blocked',
    });
  });

  it('número oficial novo não afirma nada sobre conexão', () => {
    const facts = cloudDetailFacts({
      channels: [],
      current: null,
      checkReason: null,
      sendState: undefined,
    });
    expect(accepted('channels', '/settings', facts)).toEqual({
      channel_type: 'whatsapp_cloud',
      view: 'new',
      channel_count: 0,
      not_connected: 0,
    });
  });

  it('QRCode: lista, instância em foco e sem Evolution', () => {
    const base = {
      configured: true,
      instances: [{ status: 'disconnected' as const }],
      limitReason: 'account_limit' as const,
      dialog: null,
      current: null,
    };
    expect(accepted('channels', '/settings', qrFacts(base))).toEqual({
      channel_type: 'whatsapp_qr',
      qr_configured: true,
      view: 'list',
      channel_count: 1,
      not_connected: 1,
      qr_limit: 'account_limit',
    });
    expect(
      accepted(
        'channels',
        '/settings',
        qrFacts({
          ...base,
          dialog: 'connect',
          current: { status: 'connecting', isDefault: true },
        })
      )
    ).toMatchObject({
      view: 'connect',
      connection_status: 'connecting',
      is_default: true,
    });
    expect(
      accepted(
        'channels',
        '/settings',
        qrFacts({
          ...base,
          configured: false,
          instances: [],
          limitReason: undefined,
        })
      )
    ).toEqual({ channel_type: 'whatsapp_qr', qr_configured: false });
  });
});

describe('disparo', () => {
  const failed = (error_message: string | null) => ({
    status: 'failed',
    error_message,
  });

  it('o código mais comum, sem texto e sem contar quem não falhou', () => {
    expect(topErrorCode([])).toBeNull();
    expect(
      topErrorCode([{ status: 'sent', error_message: '(#131026) x' }])
    ).toBeNull();
    expect(
      topErrorCode([
        failed('(#131049) x'),
        failed('(#131026) Maria +55 11 99999-0000'),
        failed('(#131026) y'),
      ])
    ).toBe('131026');
    expect(topErrorCode([failed('Maria recusou'), failed(null)])).toBe('other');
  });

  it('os contadores e a origem padrão', () => {
    const facts = broadcastFacts(
      {
        status: 'failed',
        source: undefined,
        total_recipients: 120,
        sent_count: 83,
        delivered_count: 80,
        failed_count: 37,
        scheduled_at: undefined,
      },
      [failed('(#131042) x')]
    );
    expect(accepted('broadcast', '/broadcasts/[id]', facts)).toEqual({
      status: 'failed',
      source: 'dashboard',
      total: 120,
      sent: 83,
      delivered: 80,
      failed: 37,
      has_schedule: false,
      top_error: '131042',
    });
  });
});

describe('automação', () => {
  const automation = {
    trigger_type: 'keyword_match' as const,
    is_active: false,
    channel_id: null,
  };

  it('no editor conta os passos dos dois ramos', () => {
    const steps = [
      {},
      {
        branches: { yes: [{}, { branches: { yes: [{}], no: [] } }], no: [{}] },
      },
    ];
    expect(
      accepted(
        'automation',
        '/automations/[id]/edit',
        automationFacts(automation, { steps })
      )
    ).toEqual({
      trigger_type: 'keyword_match',
      active: false,
      channel_scope: 'all',
      step_count: 6,
    });
  });

  it('nos registros: última execução e falhas; parcial conta como falha', () => {
    const facts = automationFacts(
      { ...automation, channel_id: 'c' },
      {
        logs: [
          { status: 'partial' },
          { status: 'success' },
          { status: 'failed' },
        ],
      }
    );
    expect(accepted('automation', '/automations/[id]/logs', facts)).toEqual({
      trigger_type: 'keyword_match',
      active: false,
      channel_scope: 'one',
      last_run: 'partial',
      failed_recent: 2,
    });
    expect(automationFacts(automation, { logs: [] }).last_run).toBe('none');
  });
});

describe('fluxo', () => {
  it('editor e execuções', () => {
    expect(
      accepted(
        'flow',
        '/flows/[id]',
        flowEditorFacts({
          trigger_type: 'keyword',
          status: 'draft',
          nodes: [1, 2],
        })
      )
    ).toEqual({ trigger_type: 'keyword', status: 'draft', node_count: 2 });
    expect(
      accepted(
        'flow',
        '/flows/[id]/runs',
        flowRunsFacts([{ status: 'timed_out' }, { status: 'failed' }])
      )
    ).toEqual({ last_run: 'timed_out', failed_recent: 1 });
    expect(flowRunsFacts([])).toEqual({ last_run: 'none', failed_recent: 0 });
  });
});

describe('templates', () => {
  const list = [
    { status: 'APPROVED' as const },
    { status: 'REJECTED' as const },
    { status: undefined },
  ];

  it('sem diálogo, só contagens', () => {
    expect(
      accepted('templates', '/settings', templateFacts(list, null))
    ).toEqual({ total: 3, approved: 1, pending: 0, rejected: 1, paused: 0 });
  });

  it('com diálogo, o template em foco', () => {
    expect(
      accepted(
        'templates',
        '/settings',
        templateFacts(list, {
          kind: 'edit',
          template: {
            status: 'REJECTED',
            category: 'Marketing',
            quality_score: 'RED',
          },
        })
      )
    ).toMatchObject({
      dialog: 'edit',
      status: 'REJECTED',
      category: 'Marketing',
      quality: 'RED',
    });
    expect(
      accepted(
        'templates',
        '/settings',
        templateFacts([], { kind: 'create', template: null })
      )
    ).toMatchObject({ dialog: 'create', total: 0 });
  });
});
