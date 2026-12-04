import { describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { WacrmClient } from '../client.js';
import { broadcastsTools } from './broadcasts.js';

const textOf = (r: CallToolResult) =>
  (r.content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('\n');

const BROADCAST = {
  id: 'b1',
  name: 'Julho',
  status: 'draft',
  template_name: 'promo',
  template_language: 'pt_BR',
  channel_id: null,
  audience: { type: 'tags', tag_ids: ['t1'] },
  scheduled_at: null,
  scheduled_timezone: null,
  ab_test: null,
};
const DRY_SEND = {
  dry_run: true,
  valid: true,
  would_write: {
    broadcast_id: 'b1',
    status: 'sending',
    channel_id: 'ch-a',
    estimated_recipients: 42,
    batch_limit: 1000,
  },
};

type Call = {
  method: string;
  url: string;
  body: unknown;
  idempotencyKey: string | null;
};

/** Connects every broadcast tool to a fake API that records each request. */
async function connect(
  broadcast: Record<string, unknown> = BROADCAST,
  opts: { dryRunError?: { status: number; code: string; message: string } } = {}
) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    calls.push({
      method,
      url: url.pathname + url.search,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      idempotencyKey: headers.get('Idempotency-Key'),
    });
    const isDry = url.searchParams.get('dry_run') === 'true';
    if (isDry && opts.dryRunError) {
      const { status, code, message } = opts.dryRunError;
      return new Response(JSON.stringify({ error: { code, message } }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    let data: unknown = broadcast;
    if (isDry) {
      data = url.pathname.endsWith('/send')
        ? DRY_SEND
        : { dry_run: true, valid: true, would_write: { status: 'scheduled' } };
    } else if (method === 'GET' && url.pathname.endsWith('/broadcasts')) {
      data = [broadcast];
    }
    return new Response(
      JSON.stringify(
        Array.isArray(data) ? { data, meta: { next_cursor: null } } : { data }
      ),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  const api = new WacrmClient(
    { baseUrl: 'https://crm.test', apiKey: 'k' },
    { fetch: fetchMock as unknown as typeof fetch }
  );
  for (const tool of broadcastsTools) tool.register(server, api);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { call, calls, client, close: () => client.close() };
}

/** Requests that change something (not a read, not a dry run). */
const writes = (calls: Call[]) =>
  calls.filter((c) => c.method !== 'GET' && !c.url.includes('dry_run=true'));
const P = '/api/v1/broadcasts';

describe('broadcasts toolset definitions', () => {
  it('declares the inventory names, category and confirmation', () => {
    const byName = Object.fromEntries(broadcastsTools.map((t) => [t.name, t]));
    const expected: Record<string, [string, string]> = {
      list_broadcasts: ['read', 'none'],
      create_broadcast_draft: ['write', 'none'],
      update_broadcast_draft: ['write', 'confirm'],
      cancel_broadcast: ['write', 'confirm'],
      delete_broadcast_draft: ['delete', 'confirm_name'],
      schedule_broadcast: ['broadcast', 'confirm'],
      send_broadcast_draft: ['broadcast', 'confirm'],
    };
    expect(Object.keys(byName).sort()).toEqual(Object.keys(expected).sort());
    for (const [name, [category, confirmation]] of Object.entries(expected)) {
      expect(byName[name].toolsets).toEqual(['broadcasts']);
      expect(byName[name].category).toBe(category);
      expect(byName[name].confirmation).toBe(confirmation);
    }
  });

  it('does not redefine the core send_broadcast / get_broadcast', () => {
    const names = broadcastsTools.map((t) => t.name);
    expect(names).not.toContain('send_broadcast');
    expect(names).not.toContain('get_broadcast');
  });
});

describe('send_broadcast_draft', () => {
  it('without confirm: dry run only, summary with the estimate, nothing sent', async () => {
    const { call, calls, close } = await connect();
    const res = await call('send_broadcast_draft', { id: 'b1' });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/Not executed/);
    expect(textOf(res)).toMatch(/about 42 contact/);
    expect(writes(calls)).toEqual([]);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}/b1`,
      `POST ${P}/b1/send?dry_run=true`,
    ]);
    await close();
  });

  it('confirm=false is not confirm', async () => {
    const { call, calls, close } = await connect();
    await call('send_broadcast_draft', { id: 'b1', confirm: false });
    expect(writes(calls)).toEqual([]);
    await close();
  });

  it('a refused dry run (outside the window) surfaces the error, nothing sent', async () => {
    const { call, calls, close } = await connect(BROADCAST, {
      dryRunError: {
        status: 409,
        code: 'outside_send_window',
        message: 'Outside the allowed send window. Next opening: x.',
      },
    });
    const res = await call('send_broadcast_draft', { id: 'b1' });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/outside_send_window/);
    expect(writes(calls)).toEqual([]);
    await close();
  });

  it('with confirm: one POST to /send carrying an Idempotency-Key', async () => {
    const { call, calls, close } = await connect();
    await call('send_broadcast_draft', {
      id: 'b1',
      window_override: true,
      confirm: true,
    });
    const sent = writes(calls);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      method: 'POST',
      url: `${P}/b1/send`,
      body: { window_override: true },
    });
    expect(sent[0].idempotencyKey).toBeTruthy();
    await close();
  });
});

describe('schedule_broadcast', () => {
  const args = { id: 'b1', scheduled_at: '2026-12-08T12:00:00-03:00' };

  it('without confirm: dry run only, nothing scheduled', async () => {
    const { call, calls, close } = await connect();
    const res = await call('schedule_broadcast', args);
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/Schedule broadcast "Julho"/);
    expect(writes(calls)).toEqual([]);
    expect(calls[1]).toMatchObject({
      method: 'POST',
      url: `${P}/b1/schedule?dry_run=true`,
      body: { scheduled_at: args.scheduled_at },
    });
    await close();
  });

  it('with confirm: schedules', async () => {
    const { call, calls, close } = await connect();
    await call('schedule_broadcast', {
      ...args,
      time_zone: 'America/Sao_Paulo',
      confirm: true,
    });
    expect(writes(calls)).toEqual([
      expect.objectContaining({
        method: 'POST',
        url: `${P}/b1/schedule`,
        body: {
          scheduled_at: args.scheduled_at,
          time_zone: 'America/Sao_Paulo',
        },
      }),
    ]);
    await close();
  });
});

describe('cancel_broadcast', () => {
  const scheduled = {
    ...BROADCAST,
    status: 'scheduled',
    scheduled_at: '2026-12-08T15:00:00Z',
  };

  it('without confirm: summary only', async () => {
    const { call, calls, close } = await connect(scheduled);
    const res = await call('cancel_broadcast', { id: 'b1' });
    expect(textOf(res)).toMatch(/Unschedule broadcast "Julho"/);
    expect(writes(calls)).toEqual([]);
    await close();
  });

  it('not scheduled: explains and changes nothing', async () => {
    const { call, calls, close } = await connect({
      ...BROADCAST,
      status: 'sending',
    });
    const res = await call('cancel_broadcast', { id: 'b1' });
    expect(res.isError).toBe(true);
    expect(textOf(res)).toMatch(/not scheduled/);
    expect(writes(calls)).toEqual([]);
    await close();
  });

  it('with confirm: POST /cancel', async () => {
    const { call, calls, close } = await connect(scheduled);
    await call('cancel_broadcast', { id: 'b1', confirm: true });
    expect(writes(calls).map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST ${P}/b1/cancel`,
    ]);
    await close();
  });
});

describe('delete_broadcast_draft', () => {
  it('needs confirm and the exact current name', async () => {
    const { call, calls, close } = await connect();
    expect(
      (await call('delete_broadcast_draft', { id: 'b1', confirm: true }))
        .isError
    ).toBe(true);
    expect(
      (
        await call('delete_broadcast_draft', {
          id: 'b1',
          confirm: true,
          expected_name: 'Agosto',
        })
      ).isError
    ).toBe(true);
    expect(writes(calls)).toEqual([]);
    await call('delete_broadcast_draft', {
      id: 'b1',
      confirm: true,
      expected_name: 'Julho',
    });
    expect(writes(calls).map((c) => `${c.method} ${c.url}`)).toEqual([
      `DELETE ${P}/b1`,
    ]);
    await close();
  });
});

describe('drafts and reads', () => {
  it('create sends draft: true and never touches /send', async () => {
    const { call, calls, close } = await connect();
    await call('create_broadcast_draft', {
      template_name: 'promo',
      audience: { type: 'all' },
      dry_run: true,
    });
    await call('create_broadcast_draft', {
      template_name: 'promo',
      recipients: [{ to: '+5511999990001' }],
    });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST ${P}?dry_run=true`,
      `POST ${P}`,
    ]);
    expect(calls[0].body).toEqual({
      template_name: 'promo',
      audience: { type: 'all' },
      draft: true,
    });
    expect(calls[1].body).toMatchObject({ draft: true });
    await close();
  });

  it('create refuses both or neither audience/recipients locally', async () => {
    const { call, calls, close } = await connect();
    const res = await call('create_broadcast_draft', {
      template_name: 'promo',
    });
    expect(res.isError).toBe(true);
    expect(calls).toEqual([]);
    await close();
  });

  it('per-recipient params are not part of the draft schema', async () => {
    const { call, calls, close } = await connect();
    await call('create_broadcast_draft', {
      template_name: 'promo',
      recipients: [{ to: '+5511999990001', params: ['Ana'] }],
    });
    // zod strips unknown keys: params never reach the API.
    expect(calls[0]?.body).toEqual({
      template_name: 'promo',
      recipients: [{ to: '+5511999990001' }],
      draft: true,
    });
    await close();
  });

  it('update sends only what was passed; empty update is refused', async () => {
    const { call, calls, close } = await connect();
    expect((await call('update_broadcast_draft', { id: 'b1' })).isError).toBe(
      true
    );
    await call('update_broadcast_draft', { id: 'b1', name: 'Agosto' });
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([
      expect.objectContaining({
        method: 'PATCH',
        url: `${P}/b1`,
        body: { name: 'Agosto' },
      }),
    ]);
    await close();
  });

  it('list passes the status filter', async () => {
    const { call, calls, close } = await connect();
    await call('list_broadcasts', { status: 'scheduled', limit: 5 });
    expect(calls[0].url).toBe(`${P}?limit=5&status=scheduled`);
    await close();
  });
});

describe('update_broadcast_draft on a scheduled broadcast (Q-18)', () => {
  const SCHEDULED = {
    ...BROADCAST,
    status: 'scheduled',
    scheduled_at: '2026-12-10T12:00:00Z',
  };

  it('a SCHEDULED broadcast needs confirm: without it, a summary and no write', async () => {
    const { call, calls, close } = await connect(SCHEDULED);
    const gated = await call('update_broadcast_draft', {
      id: 'b1',
      template_name: 'promo_v2',
    });
    expect(gated.isError).toBe(true);
    const text = textOf(gated);
    expect(text).toMatch(/requires confirm=true/);
    expect(text).toContain(
      'broadcast "Julho" (template "promo"), which is SCHEDULED for "2026-12-10T12:00:00Z"'
    );
    expect(text).toMatch(/"template_name": "promo_v2"/);
    expect(calls.map((c) => c.method)).toEqual(['GET']);

    await call('update_broadcast_draft', {
      id: 'b1',
      template_name: 'promo_v2',
      dry_run: true,
    });
    await call('update_broadcast_draft', {
      id: 'b1',
      template_name: 'promo_v2',
      confirm: true,
    });
    await close();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}/b1`,
      `PATCH ${P}/b1?dry_run=true`,
      `PATCH ${P}/b1`,
    ]);
    expect(calls[2].body).toEqual({ template_name: 'promo_v2' });
  });

  it('a draft needs no confirm', async () => {
    const { call, calls, close } = await connect();
    const res = await call('update_broadcast_draft', { id: 'b1', name: 'X' });
    await close();
    expect(res.isError).toBeFalsy();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}/b1`,
      `PATCH ${P}/b1`,
    ]);
  });
});
