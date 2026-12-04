import { describe, expect, it } from 'vitest';

import { ServiceError } from '@/lib/service/types';
import type { BroadcastRow } from '@/lib/broadcasts/service';

import {
  MAX_DRAFT_RECIPIENTS,
  parseAudience,
  parseDraftCreate,
  parseDraftPatch,
  parseRecipients,
  parseScheduleBody,
  parseSendBody,
  parseStatusFilter,
  publicAudience,
  serializeBroadcast,
} from './broadcasts';

// SPEC 090 F7: the public bodies are closed (unknown keys → 400), snake
// case on the wire and the dashboard's camelCase inside; only filter
// audiences or a phone list without per-recipient params (P-9).

function badRequest(run: () => unknown, match?: RegExp): void {
  let err: unknown;
  try {
    run();
  } catch (e) {
    err = e;
  }
  expect(err).toBeInstanceOf(ServiceError);
  expect((err as ServiceError).status).toBe(400);
  if (match) expect((err as ServiceError).message).toMatch(match);
}

describe('parseAudience', () => {
  it('maps the three filter types to the dashboard shape', () => {
    expect(parseAudience({ type: 'all' })).toEqual({ type: 'all' });
    expect(
      parseAudience({
        type: 'tags',
        tag_ids: ['t1', 't1'],
        exclude_tag_ids: ['t2'],
      })
    ).toEqual({ type: 'tags', tagIds: ['t1'], excludeTagIds: ['t2'] });
    expect(
      parseAudience({
        type: 'custom_field',
        custom_field: { field_id: 'f1', operator: 'is', value: 'SP' },
      })
    ).toEqual({
      type: 'custom_field',
      customField: { fieldId: 'f1', operator: 'is', value: 'SP' },
    });
  });

  it('refuses staged, csv, contact_ids and unknown keys', () => {
    badRequest(() => parseAudience({ type: 'staged' }), /recipients/);
    badRequest(() => parseAudience({ type: 'csv' }));
    badRequest(() => parseAudience({ type: 'contact_ids' }));
    badRequest(() => parseAudience({ type: 'all', tagIds: ['x'] }));
    badRequest(() => parseAudience({ type: 'tags', tag_ids: [] }));
    badRequest(() =>
      parseAudience({
        type: 'custom_field',
        custom_field: { field_id: 'f1', operator: 'gt', value: '1' },
      })
    );
  });
});

describe('parseRecipients', () => {
  it('normalizes and de-duplicates', () => {
    const phones = parseRecipients([
      { to: '+5511999990001' },
      { to: '+55 (11) 99999-0001' },
      { to: '+5511999990002' },
    ]);
    expect(phones).toHaveLength(2);
    expect(phones.every((p) => /^\d+$/.test(p))).toBe(true);
  });

  it('refuses params (P-9), bad numbers, empty and over the cap', () => {
    badRequest(
      () => parseRecipients([{ to: '+5511999990001', params: ['x'] }]),
      /template_variables/
    );
    badRequest(() => parseRecipients([{ to: '123' }]));
    badRequest(() => parseRecipients([]));
    badRequest(() =>
      parseRecipients(
        Array.from({ length: MAX_DRAFT_RECIPIENTS + 1 }, () => ({
          to: '+5511999990001',
        }))
      )
    );
  });
});

describe('parseDraftCreate', () => {
  it('reads a draft body (template_language defaults to en_US)', () => {
    expect(
      parseDraftCreate({
        draft: true,
        name: ' Julho ',
        template_name: 'promo',
        channel_id: 'ch-1',
        template_variables: { '1': { type: 'field', value: 'name' } },
        audience: { type: 'all' },
      })
    ).toEqual({
      name: 'Julho',
      templateName: 'promo',
      templateLanguage: 'en_US',
      channelId: 'ch-1',
      variables: { '1': { type: 'field', value: 'name' } },
      audience: { type: 'all' },
    });
  });

  it('exactly one of audience and recipients', () => {
    badRequest(() => parseDraftCreate({ draft: true, template_name: 'p' }));
    badRequest(() =>
      parseDraftCreate({
        draft: true,
        template_name: 'p',
        audience: { type: 'all' },
        recipients: [{ to: '+5511999990001' }],
      })
    );
  });

  it('refuses unknown keys, a missing template and a non-http media URL', () => {
    badRequest(() =>
      parseDraftCreate({ template_name: 'p', audience: { type: 'all' }, x: 1 })
    );
    badRequest(() => parseDraftCreate({ audience: { type: 'all' } }));
    badRequest(() =>
      parseDraftCreate({
        template_name: 'p',
        audience: { type: 'all' },
        header_media_url: 'file:///etc/passwd',
      })
    );
  });
});

describe('parseDraftPatch', () => {
  it('only the keys sent', () => {
    expect(parseDraftPatch({ name: 'x', channel_id: null })).toEqual({
      name: 'x',
      channelId: null,
    });
  });

  it('no state change and no recipients through PATCH', () => {
    badRequest(() => parseDraftPatch({ status: 'scheduled' }), /schedule/);
    badRequest(() => parseDraftPatch({ draft: false }));
    badRequest(() => parseDraftPatch({ recipients: [] }), /created/);
  });
});

describe('schedule and send bodies', () => {
  it('schedule needs a date; time zone defaults to São Paulo', () => {
    expect(parseScheduleBody({ scheduled_at: '2026-12-08T15:00:00Z' })).toEqual(
      {
        scheduledAt: new Date('2026-12-08T15:00:00Z'),
        timeZone: 'America/Sao_Paulo',
        windowOverride: false,
      }
    );
    badRequest(() => parseScheduleBody(null));
    badRequest(() => parseScheduleBody({ scheduled_at: 'amanhã' }));
    badRequest(() =>
      parseScheduleBody({
        scheduled_at: '2026-12-08T15:00:00Z',
        time_zone: 'Mars/Base',
      })
    );
    badRequest(() =>
      parseScheduleBody({
        scheduled_at: '2026-12-08T15:00:00Z',
        window_override: 'yes',
      })
    );
  });

  it('send takes an empty body', () => {
    expect(parseSendBody(null)).toEqual({
      timeZone: 'America/Sao_Paulo',
      windowOverride: false,
    });
    expect(parseSendBody({ window_override: true })).toMatchObject({
      windowOverride: true,
    });
    badRequest(() => parseSendBody({ scheduled_at: 'x' }));
  });
});

describe('parseStatusFilter', () => {
  const r = (q: string) =>
    new Request(`https://crm.test/api/v1/broadcasts${q}`);
  it('accepts the listable statuses only', () => {
    expect(parseStatusFilter(r(''))).toBeUndefined();
    expect(parseStatusFilter(r('?status=draft'))).toBe('draft');
    expect(() => parseStatusFilter(r('?status=paused'))).toThrow();
  });
});

describe('wire shape', () => {
  const row: BroadcastRow = {
    id: 'b1',
    name: 'Julho',
    status: 'scheduled',
    source: null,
    template_name: 'promo',
    template_language: 'pt_BR',
    template_variables: { '1': { type: 'static', value: 'Oi' } },
    audience_filter: { type: 'csv', importedRows: 3 },
    channel_id: 'ch-1',
    header_media_url: null,
    check_before_send: null,
    scheduled_at: '2026-12-08T15:00:00Z',
    scheduled_timezone: 'America/Sao_Paulo',
    window_override: null,
    variant_label: 'A',
    parent_broadcast_id: null,
    ab_split_percent: 50,
    total_recipients: null,
    sent_count: 2,
    delivered_count: null,
    read_count: null,
    replied_count: null,
    failed_count: null,
    created_at: '2026-12-01T00:00:00Z',
    updated_at: null,
  };

  it('keeps the fields the old GET had, gains the new ones, hides the account', () => {
    const out = serializeBroadcast(row);
    expect(out).toMatchObject({
      id: 'b1',
      name: 'Julho',
      status: 'scheduled',
      template_name: 'promo',
      template_language: 'pt_BR',
      channel_id: 'ch-1',
      total_recipients: 0,
      sent_count: 2,
      source: 'dashboard',
      audience: { type: 'staged' },
      window_override: false,
      ab_test: { variant: 'A', parent_broadcast_id: null, split_percent: 50 },
    });
    expect(out).not.toHaveProperty('account_id');
    expect(out).not.toHaveProperty('user_id');
  });

  it('publicAudience back to snake_case', () => {
    expect(
      publicAudience({
        type: 'custom_field',
        customField: { fieldId: 'f', operator: 'is', value: 'v' },
        excludeTagIds: ['t'],
      })
    ).toEqual({
      type: 'custom_field',
      custom_field: { field_id: 'f', operator: 'is', value: 'v' },
      exclude_tag_ids: ['t'],
    });
    expect(publicAudience(null)).toBeNull();
  });
});
