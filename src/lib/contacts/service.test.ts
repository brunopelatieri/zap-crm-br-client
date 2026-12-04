import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

// recordActivity grava com supabaseAdmin(): aqui só registra a chamada.
const recordActivity = vi.fn<(...args: unknown[]) => Promise<void>>(
  async () => {}
);
vi.mock('@/lib/activity/record', () => ({
  recordActivity: (...args: unknown[]) => recordActivity(...args),
}));

import { fakeDb, type Row } from '@/lib/ai/tools/test-fake-db';
import { WrittenRef } from '@/lib/service/read-after-write';
import type { ServiceCtx } from '@/lib/service/types';
import { ServiceError } from '@/lib/service/types';

import {
  addContactTags,
  createContact,
  deleteContact,
  getContact,
  listContacts,
  parseConsent,
  parseContactPatch,
  parseCustomFields,
  parseTagNames,
  parseUpdatedSince,
  removeContactTag,
  serializeContactDetail,
  updateContact,
} from './service';

// SPEC 090 F2: o serviço contra um banco em memória com DUAS contas e o
// cliente service_role da API (sem RLS). Os filtros `.eq()`/`.in()` são
// aplicados de verdade: um serviço que esquecesse `account_id` acharia
// o contato da outra conta e o teste veria.

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const C_A = 'aaaaaaaa-1111-4000-8000-000000000001';
const C_B = 'bbbbbbbb-1111-4000-8000-000000000002';
const T_VIP = 'aaaaaaaa-5555-4000-8000-000000000001';
const T_LEAD = 'aaaaaaaa-5555-4000-8000-000000000002';
const T_VIP_B = 'bbbbbbbb-5555-4000-8000-000000000003';
const F_CPF = 'aaaaaaaa-3333-4000-8000-000000000001';
const F_PLAN = 'aaaaaaaa-3333-4000-8000-000000000002';
const F_DUP1 = 'aaaaaaaa-3333-4000-8000-000000000003';
const F_DUP2 = 'aaaaaaaa-3333-4000-8000-000000000004';
const F_B = 'bbbbbbbb-3333-4000-8000-000000000005';
const CONV_A = 'aaaaaaaa-2222-4000-8000-000000000001';
const CONV_B = 'bbbbbbbb-2222-4000-8000-000000000002';

function seed(): Record<string, Row[]> {
  return {
    accounts: [
      { id: A, owner_user_id: 'owner-a' },
      { id: B, owner_user_id: 'owner-b' },
    ],
    contacts: [
      {
        id: C_A,
        account_id: A,
        phone: '5511987654321',
        name: 'Ana',
        email: null,
        company: null,
        avatar_url: null,
        opt_in_status: 'opted_in',
        opt_in_source: 'manual',
        opt_in_updated_at: '2026-11-01T00:00:00Z',
        created_at: '2026-10-01T00:00:00Z',
        updated_at: '2026-11-20T00:00:00Z',
        contact_tags: [{ tags: { id: T_VIP, name: 'VIP', color: '#f00' } }],
        contact_custom_values: [
          { value: '123', custom_fields: { id: F_CPF, field_name: 'CPF' } },
        ],
      },
      {
        id: C_B,
        account_id: B,
        phone: '5521987654321',
        name: 'Bia',
        created_at: '2026-10-01T00:00:00Z',
        updated_at: '2026-10-01T00:00:00Z',
      },
    ],
    tags: [
      { id: T_VIP, account_id: A, name: 'VIP', color: '#f00' },
      { id: T_LEAD, account_id: A, name: 'Lead', color: '#0f0' },
      { id: T_VIP_B, account_id: B, name: 'VIP', color: '#00f' },
    ],
    contact_tags: [
      { id: 'ct1', contact_id: C_A, tag_id: T_VIP },
      { id: 'ct2', contact_id: C_B, tag_id: T_VIP_B },
    ],
    custom_fields: [
      { id: F_CPF, account_id: A, field_name: 'CPF' },
      { id: F_PLAN, account_id: A, field_name: 'Plano' },
      { id: F_DUP1, account_id: A, field_name: 'Cidade' },
      { id: F_DUP2, account_id: A, field_name: 'cidade' },
      { id: F_B, account_id: B, field_name: 'Plano' },
    ],
    contact_custom_values: [
      { id: 'cv1', contact_id: C_A, custom_field_id: F_CPF, value: '123' },
      { id: 'cv2', contact_id: C_B, custom_field_id: F_B, value: 'x' },
    ],
    conversations: [
      { id: CONV_A, account_id: A, contact_id: C_A },
      { id: CONV_B, account_id: B, contact_id: C_B },
    ],
    messages: [
      { id: 'm1', conversation_id: CONV_A },
      { id: 'm2', conversation_id: CONV_A },
      { id: 'm3', conversation_id: CONV_B },
    ],
    contact_notes: [{ id: 'n1', contact_id: C_A }],
    form_responses: [{ id: 'r1', account_id: A, contact_id: C_A }],
    deals: [{ id: 'd1', account_id: A, contact_id: C_A }],
    broadcast_recipients: [],
    flow_runs: [{ id: 'f1', account_id: A, contact_id: C_A }],
  };
}

/**
 * Acrescenta ao banco falso o que o serviço usa e ele não tem: `gte`,
 * `or`/`like` (sem efeito: o teste não depende deles) e
 * `select(…, { count, head })`.
 */
function extend(db: SupabaseClient): SupabaseClient {
  const from = (table: string) => {
    const inner = (db as unknown as { from: (t: string) => Row }).from(table);
    let countMode = false;
    const gte: Array<[string, string]> = [];
    const proxy: Row = new Proxy(inner, {
      get(target, prop) {
        if (prop === 'select') {
          return (_cols?: string, o?: { count?: string }) => {
            if (o?.count) countMode = true;
            (target.select as () => unknown)();
            return proxy;
          };
        }
        if (prop === 'gte') {
          return (col: string, v: string) => {
            gte.push([col, v]);
            return proxy;
          };
        }
        if (prop === 'or' || prop === 'like') return () => proxy;
        // O Postgres dá UUID ao id; o banco falso, `gen-N`.
        if (prop === 'insert') {
          return (v: Row | Row[]) => {
            const withId = (r: Row) => ({ id: crypto.randomUUID(), ...r });
            (target.insert as (x: unknown) => unknown)(
              Array.isArray(v) ? v.map(withId) : withId(v)
            );
            return proxy;
          };
        }
        if (prop === 'then') {
          return (
            res: (v: unknown) => unknown,
            rej?: (e: unknown) => unknown
          ) =>
            (target.then as (r: (v: unknown) => unknown) => Promise<unknown>)(
              (r: unknown) => {
                const out = r as { data: unknown; error: unknown };
                let data = out.data;
                if (Array.isArray(data) && gte.length) {
                  data = (data as Row[]).filter((row) =>
                    gte.every(([c, v]) => String(row[c]) >= v)
                  );
                }
                return countMode
                  ? {
                      data: null,
                      count: Array.isArray(data) ? data.length : 0,
                      error: out.error,
                    }
                  : { ...out, data };
              }
            ).then(res, rej);
        }
        const v = target[prop as string];
        if (typeof v === 'function') {
          return (...a: unknown[]) => {
            const result = (v as (...x: unknown[]) => unknown)(...a);
            return result === target ? proxy : result;
          };
        }
        return v;
      },
    });
    return proxy;
  };
  return { from, rpc: db.rpc } as unknown as SupabaseClient;
}

function setup(rpc?: NonNullable<Parameters<typeof fakeDb>[1]>['rpc']) {
  const fake = fakeDb(seed(), { rpc });
  const ctx: ServiceCtx = {
    db: extend(fake.db),
    accountId: A,
    actor: {
      kind: 'api',
      apiKeyId: 'key-1',
      apiKeyName: 'Zapier',
      auditUserId: 'owner-a',
    },
  };
  return { ...fake, ctx };
}

const API_ACTOR = { kind: 'api', keyId: 'key-1', keyName: 'Zapier' };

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

beforeEach(() => recordActivity.mockClear());

describe('serializeContactDetail', () => {
  it('adds consent and custom fields to the public contact', () => {
    const out = serializeContactDetail(seed().contacts[0]);
    expect(out.consent).toEqual({
      status: 'opted_in',
      source: 'manual',
      updated_at: '2026-11-01T00:00:00Z',
    });
    expect(out.custom_fields).toEqual([
      { id: F_CPF, name: 'CPF', value: '123' },
    ]);
    expect(out.tags).toEqual([{ id: T_VIP, name: 'VIP', color: '#f00' }]);
  });

  it('defaults a missing consent to unknown and no custom fields', () => {
    const out = serializeContactDetail(seed().contacts[1]);
    expect(out.consent).toEqual({
      status: 'unknown',
      source: null,
      updated_at: null,
    });
    expect(out.custom_fields).toEqual([]);
  });
});

describe('getContact', () => {
  it('reads a contact of the account', async () => {
    const { ctx } = setup();
    expect((await getContact(ctx, C_A)).name).toBe('Ana');
  });

  it("another account's contact is 404, never 403", async () => {
    const { ctx } = setup();
    await expectServiceError(getContact(ctx, C_B), 'not_found', 404);
  });

  it('a malformed id is 404 without touching the database', async () => {
    const { ctx, calls } = setup();
    await expectServiceError(getContact(ctx, 'nope'), 'not_found', 404);
    expect(calls).toHaveLength(0);
  });
});

describe('listContacts', () => {
  it('lists only the account contacts', async () => {
    const { ctx } = setup();
    const { items, nextCursor } = await listContacts(ctx, {
      limit: 50,
      cursor: null,
    });
    expect(items.map((c) => c.id)).toEqual([C_A]);
    expect(nextCursor).toBeNull();
  });

  it('filters by updated_since', async () => {
    const { ctx } = setup();
    const after = await listContacts(ctx, {
      limit: 50,
      cursor: null,
      updatedSince: '2026-11-21T00:00:00.000Z',
    });
    expect(after.items).toEqual([]);
    const before = await listContacts(ctx, {
      limit: 50,
      cursor: null,
      updatedSince: '2026-11-19T00:00:00.000Z',
    });
    expect(before.items.map((c) => c.id)).toEqual([C_A]);
  });

  it('rejects a tag that is not an id', async () => {
    const { ctx } = setup();
    await expectServiceError(
      listContacts(ctx, { limit: 50, cursor: null, tag: 'vip' }),
      'bad_request',
      400
    );
  });
});

describe('parseUpdatedSince', () => {
  it('accepts a date (UTC midnight) and a date-time with zone', () => {
    expect(parseUpdatedSince(null)).toBeNull();
    expect(parseUpdatedSince('2026-12-01')).toBe('2026-12-01T00:00:00.000Z');
    expect(parseUpdatedSince('2026-12-01T10:00:00Z')).toBe(
      '2026-12-01T10:00:00.000Z'
    );
    expect(parseUpdatedSince('2026-12-01T10:00:00-03:00')).toBe(
      '2026-12-01T13:00:00.000Z'
    );
  });

  it('restores a "+" offset that arrived as a space (unencoded URL)', () => {
    expect(parseUpdatedSince('2026-12-01T10:00:00 02:00')).toBe(
      '2026-12-01T08:00:00.000Z'
    );
  });

  it('rejects garbage, a time without zone and an impossible date', () => {
    for (const bad of [
      '',
      'yesterday',
      '2026-12-01T10:00:00',
      '2026-13-45',
      '1700000000',
    ]) {
      expect(() => parseUpdatedSince(bad), bad).toThrow(ServiceError);
    }
  });
});

describe('parsers', () => {
  it('parseContactPatch keeps only present keys and rejects wrong types', () => {
    expect(parseContactPatch({ name: null })).toEqual({ name: null });
    expect(parseContactPatch({ tags: ['a', 1, 'b'] })).toEqual({
      tags: ['a', 'b'],
    });
    expect(() => parseContactPatch({ email: 3 })).toThrow(/'email'/);
    expect(() => parseContactPatch([])).toThrow(/JSON object/);
  });

  it('parseCustomFields turns scalars into text and "" into a clear', () => {
    expect(
      parseCustomFields({ CPF: 123, vip: true, Plano: '', [F_CPF]: null })
    ).toEqual({ CPF: '123', vip: 'true', Plano: null, [F_CPF]: null });
    expect(() => parseCustomFields({ CPF: { x: 1 } })).toThrow(ServiceError);
    expect(() => parseCustomFields(['CPF'])).toThrow(ServiceError);
    expect(() => parseCustomFields({ CPF: 'x'.repeat(2001) })).toThrow(/2000/);
  });

  it('parseConsent mirrors the dashboard toggle', () => {
    expect(parseConsent({ status: 'opted_out' })).toBe('opted_out');
    expect(() => parseConsent({ status: 'unknown' })).toThrow(ServiceError);
    expect(() => parseConsent('opted_in')).toThrow(ServiceError);
  });

  it('parseTagNames trims and caps', () => {
    expect(parseTagNames([' vip ', 'lead'])).toEqual(['vip', 'lead']);
    expect(() => parseTagNames('vip')).toThrow(ServiceError);
    expect(() => parseTagNames([''])).toThrow(ServiceError);
    expect(() => parseTagNames(Array(51).fill('x'))).toThrow(/50/);
  });
});

describe('updateContact', () => {
  it("another account's contact is 404 and nothing is written", async () => {
    const { ctx, writes, rpcCalls } = setup();
    await expectServiceError(
      updateContact(ctx, C_B, {
        name: 'X',
        tags: ['VIP'],
        custom_fields: { Plano: 'Ouro' },
        consent: 'opted_out',
      }),
      'not_found',
      404
    );
    expect(writes).toEqual([]);
    expect(rpcCalls).toEqual([]);
  });

  it('updates scalars filtered by account', async () => {
    const { ctx, writes, tables } = setup();
    await updateContact(ctx, C_A, { company: 'Acme' });
    const update = writes.find((w) => w.table === 'contacts')!;
    expect(update.filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'id', value: C_A },
        { op: 'eq', column: 'account_id', value: A },
      ])
    );
    expect(tables.contacts.find((c) => c.id === C_B)!.company).toBeUndefined();
  });

  it('writes custom fields by name or id, and null clears', async () => {
    const { ctx, tables } = setup();
    await updateContact(ctx, C_A, {
      custom_fields: { plano: 'Ouro', [F_CPF]: null },
    });
    const mine = tables.contact_custom_values.filter(
      (v) => v.contact_id === C_A
    );
    expect(mine).toEqual([
      expect.objectContaining({ custom_field_id: F_PLAN, value: 'Ouro' }),
    ]);
    // A outra conta continua com o valor dela.
    expect(tables.contact_custom_values).toContainEqual(
      expect.objectContaining({ contact_id: C_B, value: 'x' })
    );
  });

  it('an unknown or ambiguous field is invalid_reference and writes nothing', async () => {
    const { ctx, writes } = setup();
    const err = await expectServiceError(
      updateContact(ctx, C_A, {
        name: 'Nova',
        custom_fields: { Cidade: 'SP', Nope: '1', [F_B]: 'from B' },
      }),
      'invalid_reference',
      400
    );
    expect(err.details).toEqual({
      unknown_fields: ['Nope', F_B],
      ambiguous_fields: ['Cidade'],
    });
    expect(writes).toEqual([]);
  });

  it('consent goes through set_contact_opt_in with source api and the key as actor', async () => {
    const { ctx, rpcCalls } = setup({
      set_contact_opt_in: (args) => ({
        data: [
          {
            contact_id: args.p_contact_id,
            opt_in_status: args.p_status,
            opt_in_updated_at: '2026-12-03T00:00:00Z',
            changed: true,
          },
        ],
        error: null,
      }),
    });
    await updateContact(ctx, C_A, { consent: 'opted_out' });
    expect(rpcCalls).toEqual([
      {
        name: 'set_contact_opt_in',
        args: expect.objectContaining({
          p_contact_id: C_A,
          p_status: 'opted_out',
          p_source: 'api',
        }),
      },
    ]);
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'contact.opted_out',
        accountId: A,
        actor: API_ACTOR,
      })
    );
  });

  it('replacing tags records tagged and untagged with the key as actor', async () => {
    const { ctx, tables } = setup();
    await updateContact(ctx, C_A, { tags: ['Lead'] });
    expect(
      tables.contact_tags
        .filter((t) => t.contact_id === C_A)
        .map((t) => t.tag_id)
    ).toEqual([T_LEAD]);
    const actions = recordActivity.mock.calls.map(
      (c) => (c[1] as { action: string; resourceLabel: string }).action
    );
    expect(actions.sort()).toEqual(['contact.tagged', 'contact.untagged']);
    for (const call of recordActivity.mock.calls) {
      expect(call[1]).toMatchObject({ actor: API_ACTOR, contactId: C_A });
    }
  });
});

describe('addContactTags', () => {
  it('adds without removing, creates missing tags, logs only what changed', async () => {
    const { ctx, tables } = setup();
    await addContactTags(ctx, C_A, ['vip', 'Lead', 'Nova']);
    const created = tables.tags.find((t) => t.name === 'Nova')!;
    expect(created).toMatchObject({ account_id: A, user_id: 'owner-a' });
    expect(
      tables.contact_tags
        .filter((t) => t.contact_id === C_A)
        .map((t) => t.tag_id)
        .sort()
    ).toEqual([T_VIP, T_LEAD, created.id].sort());
    expect(recordActivity).toHaveBeenCalledTimes(1);
    expect(recordActivity.mock.calls[0][1]).toMatchObject({
      action: 'contact.tagged',
      resourceType: 'contact',
      actor: API_ACTOR,
      metadata: { tags: ['Lead', 'Nova'] },
    });
  });

  it('labels the activity with the stored tag name, not the request casing', async () => {
    const { ctx } = setup();
    await addContactTags(ctx, C_A, ['LEAD']);
    expect(recordActivity.mock.calls[0][1]).toMatchObject({
      resourceLabel: 'Lead',
      metadata: { tags: ['Lead'], tag_ids: [T_LEAD] },
    });
  });

  it('nothing new: no write to contact_tags and no activity', async () => {
    const { ctx, writes } = setup();
    await addContactTags(ctx, C_A, ['VIP']);
    expect(writes.filter((w) => w.table === 'contact_tags')).toEqual([]);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it("another account's contact is 404 and no tag is created", async () => {
    const { ctx, writes } = setup();
    await expectServiceError(
      addContactTags(ctx, C_B, ['Nova']),
      'not_found',
      404
    );
    expect(writes).toEqual([]);
  });
});

describe('removeContactTag', () => {
  it('removes by name, case-insensitive, and logs it', async () => {
    const { ctx, tables } = setup();
    const out = await removeContactTag(ctx, C_A, 'vip');
    expect(out.removed).toBe(true);
    expect(tables.contact_tags.some((t) => t.contact_id === C_A)).toBe(false);
    expect(recordActivity.mock.calls[0][1]).toMatchObject({
      action: 'contact.untagged',
      resourceLabel: 'VIP',
      actor: API_ACTOR,
    });
  });

  it('a tag the contact does not have is 200 removed:false, no activity', async () => {
    const { ctx } = setup();
    const out = await removeContactTag(ctx, C_A, T_LEAD);
    expect(out.removed).toBe(false);
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it("an unknown tag, or another account's tag id, is 404", async () => {
    const { ctx, tables } = setup();
    await expectServiceError(
      removeContactTag(ctx, C_A, 'nope'),
      'not_found',
      404
    );
    await expectServiceError(
      removeContactTag(ctx, C_A, T_VIP_B),
      'not_found',
      404
    );
    expect(tables.contact_tags).toHaveLength(2);
  });

  it("another account's contact is 404", async () => {
    const { ctx, tables } = setup();
    await expectServiceError(
      removeContactTag(ctx, C_B, 'VIP'),
      'not_found',
      404
    );
    expect(tables.contact_tags).toHaveLength(2);
  });
});

describe('deleteContact', () => {
  it('reports what goes with the contact and deletes filtered by account', async () => {
    const { ctx, tables, writes } = setup();
    const out = await deleteContact(ctx, C_A);
    expect(out).toEqual({
      id: C_A,
      deleted: true,
      removed: {
        conversations: 1,
        messages: 2,
        notes: 1,
        tags: 1,
        custom_values: 1,
        form_responses: 1,
      },
      unlinked: { deals: 1, broadcast_recipients: 0, flow_runs: 1 },
    });
    const del = writes.find(
      (w) => w.table === 'contacts' && w.op === 'delete'
    )!;
    expect(del.filters).toEqual(
      expect.arrayContaining([
        { op: 'eq', column: 'id', value: C_A },
        { op: 'eq', column: 'account_id', value: A },
      ])
    );
    expect(tables.contacts.map((c) => c.id)).toEqual([C_B]);
    // A atividade `contact.deleted` é do gatilho da 084 (P-6).
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it("another account's contact is 404 and nothing is deleted", async () => {
    const { ctx, writes, tables } = setup();
    await expectServiceError(deleteContact(ctx, C_B), 'not_found', 404);
    expect(writes).toEqual([]);
    expect(tables.contacts).toHaveLength(2);
  });
});

describe('createContact', () => {
  it('finds the existing contact by phone and replaces its tags', async () => {
    const { ctx, tables } = setup();
    const out = await createContact(ctx, {
      phone: '+55 11 98765-4321',
      tags: ['Lead'],
    });
    expect(out.created).toBe(false);
    expect(out.contact.id).toBe(C_A);
    expect(
      tables.contact_tags
        .filter((t) => t.contact_id === C_A)
        .map((t) => t.tag_id)
    ).toEqual([T_LEAD]);
    expect(recordActivity).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'contact.tagged', actor: API_ACTOR })
    );
  });

  it('creates with the account owner as author and created_via api', async () => {
    const { ctx, tables } = setup();
    const out = await createContact(ctx, { phone: '+5531912345678' });
    expect(out.created).toBe(true);
    expect(tables.contacts.at(-1)).toMatchObject({
      account_id: A,
      user_id: 'owner-a',
      phone: '5531912345678',
      created_via: 'api',
    });
  });

  it('Q-22: created but the re-read fails → just the id, no throw', async () => {
    const fake = setup();
    type From = { from: (t: string) => unknown };
    const db = fake.db as unknown as From;
    const from = db.from;
    const broken = fakeDb({}, { failOn: ['contacts'] }).db as unknown as From;
    db.from = (t) =>
      t === 'contacts' && fake.writes.some((w) => w.table === t)
        ? broken.from(t)
        : from(t);
    const out = await createContact(fake.ctx, { phone: '+5531912345678' });
    const row = fake.tables.contacts.at(-1)!;
    expect(row).toMatchObject({ phone: '5531912345678' });
    expect(out).toEqual({
      contact: new WrittenRef(row.id as string),
      created: true,
    });
  });

  it('an invalid phone is 400 bad_request', async () => {
    const { ctx, writes } = setup();
    await expectServiceError(
      createContact(ctx, { phone: 'abc' }),
      'bad_request',
      400
    );
    expect(writes).toEqual([]);
  });
});
