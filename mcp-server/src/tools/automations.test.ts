import { describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { WacrmClient } from '../client.js';
import {
  AUTOMATION_SCHEMA_RESOURCE_URI,
  automationsTools,
} from './automations.js';

const textOf = (r: CallToolResult) =>
  (r.content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('\n');

const AUTOMATION = {
  id: 'au1',
  name: 'Boas-vindas',
  is_active: false,
  trigger_type: 'new_message_received',
  channel_id: null,
  steps: [],
};
const SCHEMA = { title: 'ZAP CRM BR automations', $defs: { steps: {} } };
const DRY_INVALID = {
  dry_run: true,
  valid: false,
  would_write: null,
  issues: [
    { path: 'steps', message: 'active automations need at least one step' },
  ],
};

type Call = { method: string; url: string; body: unknown };

/** Connects every automation tool to a fake API that records each request. */
async function connect(automation: Record<string, unknown> = AUTOMATION) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    calls.push({
      method,
      url: url.pathname + url.search,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    let data: unknown = automation;
    if (url.pathname.endsWith('/automations/schema')) data = SCHEMA;
    else if (url.searchParams.get('dry_run') === 'true') data = DRY_INVALID;
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  const api = new WacrmClient(
    { baseUrl: 'https://crm.test', apiKey: 'k' },
    { fetch: fetchMock as unknown as typeof fetch }
  );
  for (const tool of automationsTools) tool.register(server, api);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { call, calls, client, close: () => client.close() };
}

const writes = (calls: Call[]) =>
  calls.filter((c) => c.method !== 'GET' && !c.url.includes('dry_run=true'));
const P = '/api/v1/automations';

describe('automations toolset definitions', () => {
  it('declares the inventory names, toolset, category and confirmation', () => {
    const byName = Object.fromEntries(automationsTools.map((t) => [t.name, t]));
    const expected: Record<string, [string, string]> = {
      list_automations: ['read', 'none'],
      get_automation: ['read', 'none'],
      get_automation_schema: ['read', 'none'],
      create_automation: ['config', 'none'],
      update_automation: ['config', 'confirm'],
      duplicate_automation: ['config', 'none'],
      activate_automation: ['config', 'confirm'],
      deactivate_automation: ['config', 'none'],
      delete_automation: ['delete', 'confirm_name'],
    };
    expect(Object.keys(byName).sort()).toEqual(Object.keys(expected).sort());
    for (const [name, [category, confirmation]] of Object.entries(expected)) {
      expect(byName[name].toolsets, name).toEqual(['automations']);
      expect(byName[name].category, name).toBe(category);
      expect(byName[name].confirmation, name).toBe(confirmation);
    }
    expect(byName.activate_automation.annotations.destructiveHint).toBe(true);
    expect(byName.delete_automation.annotations.destructiveHint).toBe(true);
    expect(byName.list_automations.annotations.readOnlyHint).toBe(true);
  });
});

describe('requests', () => {
  it('read tools hit the right paths', async () => {
    const { call, calls, close } = await connect();
    await call('list_automations', { is_active: false, limit: 10 });
    await call('get_automation', { id: 'au1' });
    await call('get_automation_schema');
    await close();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}?limit=10&is_active=false`,
      `GET ${P}/au1`,
      `GET ${P}/schema`,
    ]);
  });

  it('create_automation sends only the arguments passed, dry_run as a query', async () => {
    const { call, calls, close } = await connect();
    await call('create_automation', {
      template: 'welcome_message',
      dry_run: true,
    });
    await call('create_automation', {
      name: 'Lead',
      trigger_type: 'new_contact_created',
      steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
    });
    await close();
    expect(calls).toEqual([
      {
        method: 'POST',
        url: `${P}?dry_run=true`,
        body: { template: 'welcome_message' },
      },
      {
        method: 'POST',
        url: P,
        body: {
          name: 'Lead',
          trigger_type: 'new_contact_created',
          steps: [{ step_type: 'send_message', step_config: { text: 'oi' } }],
        },
      },
    ]);
  });

  it('create_automation never forwards is_active (created inactive)', async () => {
    const { call, calls, close } = await connect();
    await call('create_automation', {
      name: 'Lead',
      trigger_type: 'new_contact_created',
      is_active: true,
    });
    await close();
    for (const c of calls) {
      expect(c.body as Record<string, unknown>).not.toHaveProperty('is_active');
    }
  });

  it('update_automation PATCHes only the changes; nothing passed is refused locally', async () => {
    const { call, calls, close } = await connect();
    const ok = await call('update_automation', {
      id: 'au1',
      name: 'Novo',
      channel_id: null,
      dry_run: true,
    });
    const empty = await call('update_automation', { id: 'au1' });
    await close();
    expect(ok.isError).toBeFalsy();
    expect(empty.isError).toBe(true);
    expect(calls).toEqual([
      {
        method: 'PATCH',
        url: `${P}/au1?dry_run=true`,
        body: { name: 'Novo', channel_id: null },
      },
    ]);
  });

  it('duplicate and deactivate POST to their action paths', async () => {
    const { call, calls, close } = await connect();
    await call('duplicate_automation', { id: 'au1' });
    await call('deactivate_automation', { id: 'au1' });
    await close();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST ${P}/au1/duplicate`,
      `POST ${P}/au1/deactivate`,
    ]);
  });
});

describe('activate_automation gate', () => {
  it('without confirm: dry run only, summary with the issues, nothing activated', async () => {
    const { call, calls, close } = await connect();
    const r = await call('activate_automation', { id: 'au1' });
    await close();
    expect(r.isError).toBe(true);
    const text = textOf(r);
    expect(text).toContain('confirm=true');
    expect(text).toContain('Activate automation "Boas-vindas"');
    expect(text).toContain('at least one step');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}/au1`,
      `POST ${P}/au1/activate?dry_run=true`,
    ]);
    expect(writes(calls)).toEqual([]);
  });

  it('already active: says so, nothing called beyond the read', async () => {
    const { call, calls, close } = await connect({
      ...AUTOMATION,
      is_active: true,
    });
    const r = await call('activate_automation', { id: 'au1' });
    await close();
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain('already active');
    expect(calls.map((c) => c.method)).toEqual(['GET']);
  });

  it('with confirm: activates', async () => {
    const { call, calls, close } = await connect();
    const r = await call('activate_automation', { id: 'au1', confirm: true });
    await close();
    expect(r.isError).toBeFalsy();
    expect(writes(calls).map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST ${P}/au1/activate`,
    ]);
  });
});

describe('delete_automation gate', () => {
  it('without confirm: summary, nothing deleted', async () => {
    const { call, calls, close } = await connect();
    const r = await call('delete_automation', {
      id: 'au1',
      expected_name: 'Boas-vindas',
    });
    await close();
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain('Delete automation "Boas-vindas"');
    expect(writes(calls)).toEqual([]);
  });

  it('wrong expected_name: refused, current name not echoed', async () => {
    const { call, calls, close } = await connect();
    const r = await call('delete_automation', {
      id: 'au1',
      confirm: true,
      expected_name: 'Outra',
    });
    await close();
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain('expected_name does not match');
    expect(textOf(r)).not.toContain('Boas-vindas');
    expect(writes(calls)).toEqual([]);
  });

  it('confirm + matching name: DELETE', async () => {
    const { call, calls, close } = await connect();
    await call('delete_automation', {
      id: 'au1',
      confirm: true,
      expected_name: ' Boas-vindas ',
    });
    await close();
    expect(writes(calls).map((c) => `${c.method} ${c.url}`)).toEqual([
      `DELETE ${P}/au1`,
    ]);
  });
});

describe('schema resource', () => {
  it(`${AUTOMATION_SCHEMA_RESOURCE_URI} returns the schema document`, async () => {
    const { client, close } = await connect();
    const res = await client.readResource({
      uri: AUTOMATION_SCHEMA_RESOURCE_URI,
    });
    await close();
    const first = res.contents[0] as { text?: string; mimeType?: string };
    expect(first.mimeType).toBe('application/json');
    expect(JSON.parse(first.text ?? '{}')).toEqual(SCHEMA);
  });
});

describe('update_automation on an active automation (Q-18)', () => {
  it('an inactive automation is edited without confirm', async () => {
    const { call, calls, close } = await connect();
    const res = await call('update_automation', { id: 'au1', name: 'Novo' });
    await close();
    expect(res.isError).toBeFalsy();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}/au1`,
      `PATCH ${P}/au1`,
    ]);
  });

  it('an ACTIVE automation needs confirm: without it, a summary and no write', async () => {
    const { call, calls, close } = await connect({
      ...AUTOMATION,
      is_active: true,
    });
    const gated = await call('update_automation', {
      id: 'au1',
      steps: [{ step_type: 'send_message', step_config: {} }],
    });
    expect(gated.isError).toBe(true);
    const text = textOf(gated);
    expect(text).toMatch(/requires confirm=true/);
    expect(text).toContain('automation "Boas-vindas", which is ACTIVE');
    expect(text).toMatch(/"is_active": true/);
    expect(writes(calls)).toEqual([]);

    await call('update_automation', { id: 'au1', name: 'X', confirm: true });
    await close();
    expect(writes(calls)).toEqual([
      { method: 'PATCH', url: `${P}/au1`, body: { name: 'X' } },
    ]);
  });
});
