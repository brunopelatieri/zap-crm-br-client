import { describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { WacrmClient } from '../client.js';
import { FORM_SCHEMA_RESOURCE_URI, formsTools } from './forms.js';

const textOf = (r: CallToolResult) =>
  (r.content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('\n');

const FORM = {
  id: 'f1',
  name: 'Lead Black Friday',
  slug: 'lead-bf',
  status: 'draft',
};
const SCHEMA = { title: 'ZAP CRM BR forms', $defs: { fields: {} } };
const DRY_INVALID = {
  dry_run: true,
  valid: false,
  would_write: null,
  issues: [
    { path: '', message: 'identity_required', code: 'identity_required' },
  ],
};

type Call = { method: string; url: string; body: unknown };

/** Connects every forms tool to a fake API that records each request. */
async function connect(form: Record<string, unknown> = FORM) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    calls.push({
      method,
      url: url.pathname + url.search,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    let data: unknown = form;
    if (url.pathname.endsWith('/forms/schema')) data = SCHEMA;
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
  for (const tool of formsTools) tool.register(server, api);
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
const P = '/api/v1/forms';

describe('forms toolset definitions', () => {
  it('declares the inventory names, toolset, category and confirmation', () => {
    const byName = Object.fromEntries(formsTools.map((t) => [t.name, t]));
    const expected: Record<string, [string, string]> = {
      list_forms: ['read', 'none'],
      get_form: ['read', 'none'],
      get_form_schema: ['read', 'none'],
      list_form_responses: ['read', 'none'],
      get_form_response: ['read', 'none'],
      create_form: ['config', 'none'],
      update_form: ['config', 'confirm'],
      update_form_fields: ['config', 'confirm'],
      publish_form: ['config', 'confirm'],
      unpublish_form: ['config', 'none'],
      archive_form: ['config', 'none'],
      restore_form: ['config', 'none'],
      duplicate_form: ['config', 'none'],
      create_form_link: ['write', 'none'],
      delete_form: ['delete', 'confirm_name'],
      delete_form_responses: ['delete', 'confirm_name'],
    };
    expect(Object.keys(byName).sort()).toEqual(Object.keys(expected).sort());
    for (const [name, [category, confirmation]] of Object.entries(expected)) {
      expect(byName[name].toolsets, name).toEqual(['forms']);
      expect(byName[name].category, name).toBe(category);
      expect(byName[name].confirmation, name).toBe(confirmation);
    }
    expect(byName.publish_form.annotations.destructiveHint).toBe(true);
    expect(byName.delete_form.annotations.destructiveHint).toBe(true);
  });
});

describe('requests', () => {
  it('read tools hit the right paths', async () => {
    const { call, calls, close } = await connect();
    await call('list_forms', { status: 'published', limit: 10 });
    await call('get_form', { id: 'f1' });
    await call('get_form_schema');
    await call('list_form_responses', {
      id: 'f1',
      status: 'completed',
      band: 'hot',
    });
    await call('get_form_response', { id: 'f1', response_id: 'r1' });
    await close();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}?limit=10&status=published`,
      `GET ${P}/f1`,
      `GET ${P}/schema`,
      `GET ${P}/f1/responses?status=completed&band=hot`,
      `GET ${P}/f1/responses/r1`,
    ]);
  });

  it('create_form sends only the arguments passed, dry_run as a query', async () => {
    const { call, calls, close } = await connect();
    await call('create_form', { template: 'lead_capture', dry_run: true });
    await call('create_form', { name: 'Lead' });
    await close();
    expect(calls).toEqual([
      {
        method: 'POST',
        url: `${P}?dry_run=true`,
        body: { template: 'lead_capture' },
      },
      { method: 'POST', url: P, body: { name: 'Lead' } },
    ]);
  });

  it('update_form PUTs only the changes; nothing passed is refused locally', async () => {
    const { call, calls, close } = await connect();
    const ok = await call('update_form', {
      id: 'f1',
      name: 'Novo',
      description: null,
    });
    const empty = await call('update_form', { id: 'f1' });
    await close();
    expect(ok.isError).toBeFalsy();
    expect(empty.isError).toBe(true);
    expect(writes(calls)).toEqual([
      {
        method: 'PUT',
        url: `${P}/f1`,
        body: { name: 'Novo', description: null },
      },
    ]);
  });

  it('update_form_fields PUTs the full list', async () => {
    const { call, calls, close } = await connect();
    const fields = [{ key: 'phone', type: 'phone', label: 'WhatsApp' }];
    await call('update_form_fields', { id: 'f1', fields });
    await close();
    expect(writes(calls)).toEqual([
      { method: 'PUT', url: `${P}/f1/fields`, body: { fields } },
    ]);
  });

  it('the transitions and duplicate POST to their own path', async () => {
    const { call, calls, close } = await connect();
    await call('unpublish_form', { id: 'f1' });
    await call('archive_form', { id: 'f1', dry_run: true });
    await call('restore_form', { id: 'f1' });
    await call('duplicate_form', { id: 'f1', name: 'Copia' });
    await close();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST ${P}/f1/unpublish`,
      `POST ${P}/f1/archive?dry_run=true`,
      `POST ${P}/f1/restore`,
      `POST ${P}/f1/duplicate`,
    ]);
    expect(calls[3].body).toEqual({ name: 'Copia' });
  });

  it('create_form_link sends contact, source and ttl', async () => {
    const { call, calls, close } = await connect();
    await call('create_form_link', { id: 'f1', contact_id: 'c1', ttl_days: 7 });
    await call('create_form_link', { id: 'f1' });
    await close();
    expect(calls).toEqual([
      {
        method: 'POST',
        url: `${P}/f1/links`,
        body: { contact_id: 'c1', ttl_days: 7 },
      },
      { method: 'POST', url: `${P}/f1/links`, body: {} },
    ]);
  });

  it('an id that the URL parser would collapse is refused before sending', async () => {
    const { call, calls, close } = await connect();
    const result = await call('get_form', { id: '..' });
    await close();
    expect(result.isError).toBe(true);
    expect(calls).toEqual([]);
  });
});

describe('publish_form confirmation (M-4)', () => {
  it('without confirm: reads, dry-runs and summarises the issues; publishes nothing', async () => {
    const { call, calls, close } = await connect();
    const result = await call('publish_form', { id: 'f1' });
    await close();
    expect(result.isError).toBe(true);
    expect(writes(calls)).toEqual([]);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}/f1`,
      `POST ${P}/f1/publish?dry_run=true`,
    ]);
    const text = textOf(result);
    expect(text).toMatch(/Not executed: this action requires confirm=true/);
    expect(text).toContain('Publish form "Lead Black Friday"');
    expect(text).toContain('/f/lead-bf');
    expect(text).toContain('"would_pass_validation": false');
    expect(text).toContain('identity_required');
  });

  it('with confirm: one real publish, no dry run', async () => {
    const { call, calls, close } = await connect();
    const result = await call('publish_form', { id: 'f1', confirm: true });
    await close();
    expect(result.isError).toBeFalsy();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `POST ${P}/f1/publish`,
    ]);
  });

  it('without confirm on a form that is not a draft: says so, no dry run', async () => {
    const { call, calls, close } = await connect({
      ...FORM,
      status: 'published',
    });
    const result = await call('publish_form', { id: 'f1' });
    await close();
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('is published; only a draft');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([`GET ${P}/f1`]);
  });
});

describe('delete_form confirmation (M-4)', () => {
  it('without confirm: reads the form, deletes nothing, summarises', async () => {
    const { call, calls, close } = await connect();
    const result = await call('delete_form', { id: 'f1' });
    await close();
    expect(result.isError).toBe(true);
    expect(writes(calls)).toEqual([]);
    expect(textOf(result)).toContain('Delete form "Lead Black Friday"');
  });

  it('a wrong name is refused without echoing the real one', async () => {
    const { call, calls, close } = await connect();
    const result = await call('delete_form', {
      id: 'f1',
      confirm: true,
      expected_name: 'Lead',
    });
    await close();
    expect(result.isError).toBe(true);
    expect(writes(calls)).toEqual([]);
    expect(textOf(result)).not.toContain('Lead Black Friday');
  });

  it('deletes with confirm and the exact name', async () => {
    const { call, calls, close } = await connect();
    const result = await call('delete_form', {
      id: 'f1',
      confirm: true,
      expected_name: ' Lead Black Friday ',
    });
    await close();
    expect(result.isError).toBeFalsy();
    expect(writes(calls)).toEqual([
      { method: 'DELETE', url: `${P}/f1`, body: undefined },
    ]);
  });
});

describe('delete_form_responses confirmation (M-4)', () => {
  it('needs ids XOR all, before any request', async () => {
    const { call, calls, close } = await connect();
    const neither = await call('delete_form_responses', { id: 'f1' });
    const both = await call('delete_form_responses', {
      id: 'f1',
      ids: ['r1'],
      all: true,
    });
    await close();
    expect(neither.isError).toBe(true);
    expect(both.isError).toBe(true);
    expect(calls).toEqual([]);
  });

  it('without confirm: summarises how many, erases nothing', async () => {
    const { call, calls, close } = await connect();
    const result = await call('delete_form_responses', { id: 'f1', all: true });
    await close();
    expect(result.isError).toBe(true);
    expect(writes(calls)).toEqual([]);
    expect(textOf(result)).toContain(
      'Erase ALL responses of form "Lead Black Friday"'
    );
  });

  it('erases with confirm and the FORM name', async () => {
    const { call, calls, close } = await connect();
    const result = await call('delete_form_responses', {
      id: 'f1',
      ids: ['r1', 'r2'],
      confirm: true,
      expected_name: 'Lead Black Friday',
    });
    await close();
    expect(result.isError).toBeFalsy();
    expect(writes(calls)).toEqual([
      {
        method: 'POST',
        url: `${P}/f1/responses/delete`,
        body: { ids: ['r1', 'r2'] },
      },
    ]);
  });
});

describe('form schema resource', () => {
  it('is listed and returns the same document as get_form_schema', async () => {
    const { client, calls, close } = await connect();
    const { resources } = await client.listResources();
    const read = await client.readResource({ uri: FORM_SCHEMA_RESOURCE_URI });
    await close();
    expect(resources.map((r) => r.uri)).toEqual([FORM_SCHEMA_RESOURCE_URI]);
    const content = read.contents[0] as { mimeType?: string; text?: string };
    expect(content.mimeType).toBe('application/json');
    expect(JSON.parse(content.text ?? '')).toEqual(SCHEMA);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}/schema`,
    ]);
  });
});

describe('editing a published form (Q-18)', () => {
  const PUBLISHED = { ...FORM, status: 'published', fields: [{}, {}] };
  const fields = [{ key: 'phone', type: 'phone', label: 'WhatsApp' }];

  it('a draft is edited without confirm (read first, then the write)', async () => {
    const { call, calls, close } = await connect();
    await call('update_form', { id: 'f1', name: 'Novo' });
    await call('update_form_fields', { id: 'f1', fields });
    await close();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      `GET ${P}/f1`,
      `PUT ${P}/f1`,
      `GET ${P}/f1`,
      `PUT ${P}/f1/fields`,
    ]);
  });

  it('update_form on a PUBLISHED form needs confirm', async () => {
    const { call, calls, close } = await connect(PUBLISHED);
    const gated = await call('update_form', { id: 'f1', slug: 'novo' });
    expect(gated.isError).toBe(true);
    const text = textOf(gated);
    expect(text).toMatch(/requires confirm=true/);
    expect(text).toContain(
      'form "Lead Black Friday" (/f/"lead-bf"), which is PUBLISHED'
    );
    expect(text).toMatch(/"slug": "novo"/);
    expect(writes(calls)).toEqual([]);
    await call('update_form', { id: 'f1', slug: 'novo', confirm: true });
    await close();
    expect(writes(calls)).toEqual([
      { method: 'PUT', url: `${P}/f1`, body: { slug: 'novo' } },
    ]);
  });

  it('update_form_fields on a PUBLISHED form needs confirm', async () => {
    const { call, calls, close } = await connect(PUBLISHED);
    const gated = await call('update_form_fields', { id: 'f1', fields });
    expect(gated.isError).toBe(true);
    const text = textOf(gated);
    expect(text).toMatch(/a block left out is removed/);
    expect(text).toMatch(/"fields": 2/);
    expect(text).toMatch(/"fields": "1 item\(s\), replacing the current list"/);
    expect(writes(calls)).toEqual([]);
    // dry_run needs no confirm.
    await call('update_form_fields', { id: 'f1', fields, dry_run: true });
    await call('update_form_fields', { id: 'f1', fields, confirm: true });
    await close();
    expect(writes(calls)).toEqual([
      { method: 'PUT', url: `${P}/f1/fields`, body: { fields } },
    ]);
  });
});
