import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { loadConfig } from '../config.js';
import { PlatformClient } from '../platform-client.js';
import { parseToolsets, RESOURCE_TOOLSETS } from '../toolsets.js';
import { ALL_TOOLS } from './index.js';
import { confirmField } from './confirm.js';
import {
  ALLOWED_DELETE_TOOL_NAMES,
  expectedAccountNameField,
  platformTool,
  platformTools,
  registerPlatformTools,
} from './platform.js';
import { jsonResult } from './shared.js';

// SPEC 091 F4a — the owner's `platform` toolset. Expectations written by
// hand on purpose: the test must not derive them from the code.
const PLATFORM_READ = [
  'platform_summary',
  'list_accounts',
  'get_account',
  'list_plans',
  'list_plan_requests',
  'list_platform_audit',
].sort();
const PLATFORM_WRITE = [
  'block_account',
  'unblock_account',
  'change_account_plan',
  'set_account_period_end',
  'record_manual_payment',
  'resolve_plan_request',
].sort();

const ASSISTANT_READ = [
  'get_assistant',
  'list_assistant_prompt_versions',
  'list_assistant_documents',
  'search_assistant_knowledge',
  'get_assistant_usage',
  'list_assistant_threads',
].sort();
const ASSISTANT_WRITE = [
  'update_assistant_prompt',
  'restore_assistant_prompt_version',
  'test_assistant',
  'create_assistant_document',
  'update_assistant_document',
  'delete_assistant_document',
].sort();

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
const DOC = '44444444-4444-4444-8444-444444444444';
const VERSION = '55555555-5555-4555-8555-555555555555';
const THREAD = '66666666-6666-4666-8666-666666666666';
const REQUEST = '33333333-3333-4333-8333-333333333333';
const KEY = `zapcrm_platform_${'A'.repeat(43)}`;

const textOf = (r: CallToolResult) =>
  (r.content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('\n');

interface Sent {
  method: string;
  url: string;
  auth: string | null;
  body: unknown;
}

async function connect(enableWrites: boolean) {
  const sent: Sent[] = [];
  const fetchMock = vi.fn(async (input: URL | string, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    sent.push({
      method: init?.method ?? 'GET',
      url,
      auth: headers.get('Authorization'),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const path = new URL(url).pathname;
    const data = path.endsWith('/assistant')
      ? { state: { systemPrompt: 'prompt atual', hasKey: true } }
      : path.endsWith('/assistant/prompt-versions')
        ? {
            versions: [
              {
                id: VERSION,
                system_prompt: 'texto antigo',
                note: 'v1',
                created_at: '2026-12-01',
              },
            ],
          }
        : path.includes('/assistant/knowledge/documents/')
          ? { id: DOC, title: 'Guia de planos', status: 'ready' }
          : path.includes('/assistant/')
            ? { ok: true }
            : url.includes('/requests/')
              ? {
                  request: {
                    id: REQUEST,
                    status: 'pending',
                    accounts: { name: 'Loja da Ana' },
                    plans: { code: 'pro' },
                  },
                }
              : url.includes('/accounts/')
                ? {
                    account: { accountId: ACCOUNT, accountName: 'Loja da Ana' },
                  }
                : { ok: true };
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  const api = new PlatformClient(
    { baseUrl: 'https://crm.test', platformKey: KEY },
    { fetch: fetchMock as unknown as typeof fetch }
  );
  registerPlatformTools(server, api, { enableWrites });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(clientSide);
  return { client, sent };
}

describe('configuration', () => {
  const BASE = { ZAPCRM_BASE_URL: 'https://crm.test' };

  it('a platform key alone is enough; writes are off by default', () => {
    const config = loadConfig({ ...BASE, ZAPCRM_PLATFORM_KEY: KEY });
    expect(config.apiKey).toBeUndefined();
    expect(config.platform).toEqual({ key: KEY, enableWrites: false });
  });

  it('ZAPCRM_PLATFORM_ENABLE_WRITES turns writes on', () => {
    const config = loadConfig({
      ...BASE,
      ZAPCRM_PLATFORM_KEY: KEY,
      ZAPCRM_PLATFORM_ENABLE_WRITES: 'true',
    });
    expect(config.platform?.enableWrites).toBe(true);
  });

  it('the account write opt-in does not turn platform writes on', () => {
    const config = loadConfig({
      ...BASE,
      ZAPCRM_PLATFORM_KEY: KEY,
      ZAPCRM_ENABLE_WRITES: 'true',
    });
    expect(config.platform?.enableWrites).toBe(false);
  });

  it('no platform key → no platform config (WACRM_ name not accepted)', () => {
    const config = loadConfig({
      ...BASE,
      ZAPCRM_API_KEY: 'k',
      WACRM_PLATFORM_KEY: KEY,
    });
    expect(config.platform).toBeUndefined();
  });

  it('an account key in ZAPCRM_PLATFORM_KEY is refused at startup, without echoing it', () => {
    const secret = `wacrm_live_${'s'.repeat(43)}`;
    let message = '';
    try {
      loadConfig({ ...BASE, ZAPCRM_PLATFORM_KEY: secret });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/zapcrm_platform_/);
    expect(message).not.toContain(secret);
  });

  it('neither key → the same error as before', () => {
    expect(() => loadConfig(BASE)).toThrow(/ZAPCRM_API_KEY/);
  });
});

describe('registration', () => {
  it('the platform toolset is never selectable through ZAPCRM_TOOLSETS', () => {
    expect(RESOURCE_TOOLSETS as readonly string[]).not.toContain('platform');
    expect([...parseToolsets('all')]).not.toContain('platform');
    expect(() => parseToolsets('platform')).toThrow(/Unknown toolset/);
  });

  it('account tools and platform tools never share a name', () => {
    const account = new Set(ALL_TOOLS.map((t) => t.name));
    for (const tool of platformTools)
      expect(account.has(tool.name)).toBe(false);
  });

  it('defines exactly the expected tools', () => {
    expect(platformTools.map((t) => t.name).sort()).toEqual(
      [
        ...PLATFORM_READ,
        ...PLATFORM_WRITE,
        ...ASSISTANT_READ,
        ...ASSISTANT_WRITE,
      ].sort()
    );
  });

  it('writes off: only the reads are listed, all read-only', async () => {
    const { client } = await connect(false);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [...PLATFORM_READ, ...ASSISTANT_READ].sort()
    );
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);
  });

  it('writes on: account writes are destructive and expose both gate fields', async () => {
    const { client } = await connect(true);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        ...PLATFORM_READ,
        ...PLATFORM_WRITE,
        ...ASSISTANT_READ,
        ...ASSISTANT_WRITE,
      ].sort()
    );
    for (const tool of tools.filter((t) => PLATFORM_WRITE.includes(t.name))) {
      expect(tool.annotations?.destructiveHint, tool.name).toBe(true);
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(false);
      const props = Object.keys(tool.inputSchema.properties ?? {});
      expect(props, tool.name).toContain('confirm');
      expect(props, tool.name).toContain('expected_account_name');
      expect(tool.inputSchema.required ?? [], tool.name).not.toContain(
        'confirm'
      );
    }
  });
});

describe('assistant group: registration', () => {
  it('writes on: assistant writes need confirm only (no account to name)', async () => {
    const { client } = await connect(true);
    const { tools } = await client.listTools();
    await client.close();
    for (const tool of tools.filter((t) => ASSISTANT_WRITE.includes(t.name))) {
      expect(tool.annotations?.destructiveHint, tool.name).toBe(true);
      const props = Object.keys(tool.inputSchema.properties ?? {});
      expect(props, tool.name).toContain('confirm');
      expect(props, tool.name).not.toContain('expected_account_name');
      expect(tool.inputSchema.required ?? [], tool.name).not.toContain(
        'confirm'
      );
    }
    for (const tool of tools.filter((t) => ASSISTANT_READ.includes(t.name))) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
    }
  });

  it('no assistant tool takes or returns a provider key', async () => {
    const { client } = await connect(true);
    const { tools } = await client.listTools();
    await client.close();
    const assistant = tools.filter((t) =>
      [...ASSISTANT_READ, ...ASSISTANT_WRITE].includes(t.name)
    );
    expect(assistant).toHaveLength(
      ASSISTANT_READ.length + ASSISTANT_WRITE.length
    );
    for (const tool of assistant) {
      for (const prop of Object.keys(tool.inputSchema.properties ?? {})) {
        expect(prop, tool.name).not.toMatch(/key|secret|password|credential/i);
      }
    }
  });

  it('update_assistant_prompt cannot touch model, budget, switch or keys', async () => {
    const { client } = await connect(true);
    const { tools } = await client.listTools();
    await client.close();
    const tool = tools.find((t) => t.name === 'update_assistant_prompt')!;
    expect(Object.keys(tool.inputSchema.properties ?? {}).sort()).toEqual([
      'confirm',
      'note',
      'system_prompt',
    ]);
  });
});

describe('A-19: the platform toolset never deletes an account, user or member', () => {
  const DELETE_WORD = /delete|remove|destroy|purge|erase|drop|wipe/i;
  const ALLOWED = 'delete_assistant_document';

  it('no tool name or title says delete, except the document of the assistant', () => {
    for (const tool of platformTools.filter((t) => t.name !== ALLOWED)) {
      expect(tool.name, tool.name).not.toMatch(DELETE_WORD);
      expect(String(tool.annotations.title), tool.name).not.toMatch(
        DELETE_WORD
      );
    }
    expect(
      platformTools.filter((t) => DELETE_WORD.test(t.name)).map((t) => t.name)
    ).toEqual([ALLOWED]);
  });

  it('the allowed delete is a confirm-gated write; the allow-list stays at one', async () => {
    const tool = platformTools.find((t) => t.name === ALLOWED)!;
    expect(tool.category).toBe('write');
    expect(tool.confirmation).toBe('confirm');
    expect(ALLOWED_DELETE_TOOL_NAMES).toEqual([ALLOWED]);
    // A delete-like name that targets anything else is still refused.
    for (const name of [
      'delete_assistant',
      'delete_assistant_account',
      'delete_assistant_documents',
      'remove_assistant_document',
      'delete_assistant_member',
    ]) {
      expect(() =>
        platformTool({
          name,
          category: 'write',
          gate: 'confirm',
          title: 'x',
          description: 'x',
          inputSchema: { confirm: confirmField },
          run: async () => jsonResult(null),
        })
      ).toThrow(/A-19/);
    }
  });

  it('the allowed delete without confirm gate is refused', () => {
    expect(() =>
      platformTool({
        name: ALLOWED,
        category: 'write',
        title: 'x',
        description: 'x',
        inputSchema: {
          confirm: confirmField,
          expected_account_name: expectedAccountNameField,
        },
        run: async () => jsonResult(null),
      })
    ).toThrow(/confirm/);
  });

  it('defining one is refused when the module loads', () => {
    for (const name of [
      'delete_account',
      'remove_member',
      'purge_user',
      'account_delete',
    ]) {
      expect(() =>
        platformTool({
          name,
          category: 'write',
          title: 'x',
          description: 'x',
          inputSchema: {
            confirm: confirmField,
            expected_account_name: expectedAccountNameField,
          },
          run: async () => jsonResult(null),
        })
      ).toThrow(/A-19/);
    }
  });

  it('a write tool without the gate fields is refused', () => {
    expect(() =>
      platformTool({
        name: 'touch_account',
        category: 'write',
        title: 'x',
        description: 'x',
        inputSchema: { account_id: z.string() },
        run: async () => jsonResult(null),
      })
    ).toThrow(/expected_account_name/);
  });

  it('the only HTTP DELETE is a knowledge document, and only with confirm', async () => {
    const { client, sent } = await connect(true);
    const args: Record<string, Record<string, unknown>> = {
      platform_summary: {},
      list_accounts: {},
      get_account: { account_id: ACCOUNT },
      list_plans: {},
      list_plan_requests: {},
      list_platform_audit: {},
      block_account: { account_id: ACCOUNT },
      unblock_account: { account_id: ACCOUNT },
      change_account_plan: { account_id: ACCOUNT, plan_code: 'pro' },
      set_account_period_end: { account_id: ACCOUNT, date: '2099-01-10' },
      record_manual_payment: {
        account_id: ACCOUNT,
        paid_at: '2026-12-01',
        periods: 1,
        method: 'pix',
        payment_ref: 'e2e-1',
      },
      resolve_plan_request: { request_id: REQUEST, decision: 'approved' },
      get_assistant: {},
      list_assistant_prompt_versions: {},
      list_assistant_documents: {},
      search_assistant_knowledge: { query: 'como pago?', plan_code: 'pro' },
      get_assistant_usage: {},
      list_assistant_threads: {},
      update_assistant_prompt: { system_prompt: 'novo' },
      restore_assistant_prompt_version: { version_id: VERSION },
      test_assistant: {},
      create_assistant_document: {
        source_type: 'text',
        title: 'T',
        content: 'C',
      },
      update_assistant_document: { document_id: DOC, title: 'novo' },
      delete_assistant_document: { document_id: DOC },
    };
    for (const tool of platformTools) {
      const result = (await client.callTool({
        name: tool.name,
        arguments: {
          ...args[tool.name],
          ...(tool.category === 'write'
            ? ASSISTANT_WRITE.includes(tool.name)
              ? { confirm: true }
              : { confirm: true, expected_account_name: 'Loja da Ana' }
            : {}),
        },
      })) as CallToolResult;
      expect(result.isError, `${tool.name}: ${textOf(result)}`).toBeFalsy();
    }
    await client.close();
    expect(sent.length).toBeGreaterThan(0);
    for (const s of sent) {
      expect(s.url.startsWith('https://crm.test/api/platform/v1/')).toBe(true);
      expect(s.auth).toBe(`Bearer ${KEY}`);
    }
    const deletes = sent.filter((s) => s.method === 'DELETE');
    expect(deletes.map((s) => s.url)).toEqual([
      `https://crm.test/api/platform/v1/assistant/knowledge/documents/${DOC}`,
    ]);
    // Nothing the model sends can ever name an account, user or member route.
    for (const s of sent.filter((s) => s.method !== 'GET')) {
      expect(s.url).not.toMatch(/\/(users?|members?)\b/);
    }
  });
});

describe('A-16: account writes need confirm and the account name', () => {
  it('without confirm: summary with the account name, nothing written', async () => {
    const { client, sent } = await connect(true);
    const result = (await client.callTool({
      name: 'block_account',
      arguments: { account_id: ACCOUNT, reason: 'inadimplente' },
    })) as CallToolResult;
    await client.close();
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/requires confirm=true/);
    expect(textOf(result)).toContain('"Loja da Ana"');
    expect(sent.every((s) => s.method === 'GET')).toBe(true);
  });

  it('wrong name: refused without echoing the right one', async () => {
    const { client, sent } = await connect(true);
    const result = (await client.callTool({
      name: 'change_account_plan',
      arguments: {
        account_id: ACCOUNT,
        plan_code: 'pro',
        confirm: true,
        expected_account_name: 'Outra Loja',
      },
    })) as CallToolResult;
    await client.close();
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/expected_account_name does not match/);
    expect(textOf(result)).not.toContain('Loja da Ana');
    expect(sent.every((s) => s.method === 'GET')).toBe(true);
  });

  it('confirmed with the right name: sends the console body', async () => {
    const { client, sent } = await connect(true);
    await client.callTool({
      name: 'record_manual_payment',
      arguments: {
        account_id: ACCOUNT,
        paid_at: '2026-12-01',
        periods: 2,
        method: 'pix',
        payment_ref: 'e2e-1',
        amount_cents: 9900,
        confirm: true,
        expected_account_name: '  Loja da Ana ',
      },
    });
    await client.close();
    const write = sent.find((s) => s.method === 'POST')!;
    expect(write.url).toBe(
      `https://crm.test/api/platform/v1/accounts/${ACCOUNT}/billing/payments`
    );
    expect(write.body).toEqual({
      paidAt: '2026-12-01',
      periods: 2,
      method: 'pix',
      paymentRef: 'e2e-1',
      amountCents: 9900,
    });
  });

  it('resolve_plan_request checks the name of the requesting account', async () => {
    const { client, sent } = await connect(true);
    const refused = (await client.callTool({
      name: 'resolve_plan_request',
      arguments: {
        request_id: REQUEST,
        decision: 'approved',
        confirm: true,
        expected_account_name: 'Outra',
      },
    })) as CallToolResult;
    expect(refused.isError).toBe(true);
    await client.callTool({
      name: 'resolve_plan_request',
      arguments: {
        request_id: REQUEST,
        decision: 'rejected',
        note: 'fora do perfil',
        confirm: true,
        expected_account_name: 'Loja da Ana',
      },
    });
    await client.close();
    const patches = sent.filter((s) => s.method === 'PATCH');
    expect(patches).toHaveLength(1);
    expect(patches[0].body).toEqual({
      decision: 'rejected',
      note: 'fora do perfil',
    });
  });
});

describe('assistant group: confirm gate', () => {
  async function call(name: string, args: Record<string, unknown>) {
    const { client, sent } = await connect(true);
    const result = (await client.callTool({
      name,
      arguments: args,
    })) as CallToolResult;
    await client.close();
    return { result, sent };
  }
  const writes = (sent: Sent[]) => sent.filter((s) => s.method !== 'GET');

  it.each([
    ['update_assistant_prompt', { system_prompt: 'novo texto' }],
    ['restore_assistant_prompt_version', { version_id: VERSION }],
    ['test_assistant', {}],
    [
      'create_assistant_document',
      { source_type: 'text', title: 'T', content: 'C' },
    ],
    ['update_assistant_document', { document_id: DOC, title: 'novo' }],
    ['delete_assistant_document', { document_id: DOC }],
  ])('%s without confirm: summary, nothing written', async (name, args) => {
    const { result, sent } = await call(name, args);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/requires confirm=true/);
    expect(writes(sent)).toEqual([]);
  });

  it('confirm=false is not confirm', async () => {
    const { result, sent } = await call('delete_assistant_document', {
      document_id: DOC,
      confirm: false,
    });
    expect(result.isError).toBe(true);
    expect(writes(sent)).toEqual([]);
  });

  it('the delete preview names the document, quoted, and says it cannot be undone', async () => {
    const { result } = await call('delete_assistant_document', {
      document_id: DOC,
    });
    expect(textOf(result)).toContain('"Guia de planos"');
    expect(textOf(result)).toMatch(/cannot be undone/);
  });

  it('update_assistant_prompt: preview shows sizes; confirmed sends only the prompt', async () => {
    const preview = await call('update_assistant_prompt', {
      system_prompt: 'novo texto',
      note: 'ajuste',
    });
    expect(textOf(preview.result)).toContain('"current_chars": 12');
    expect(textOf(preview.result)).toContain('"new_chars": 10');

    const { sent } = await call('update_assistant_prompt', {
      system_prompt: 'novo texto',
      note: 'ajuste',
      confirm: true,
    });
    const [write] = writes(sent);
    expect(write.method).toBe('PATCH');
    expect(write.url).toBe('https://crm.test/api/platform/v1/assistant');
    expect(write.body).toEqual({
      system_prompt: 'novo texto',
      prompt_note: 'ajuste',
    });
  });

  it('restore and test send the right requests when confirmed', async () => {
    const restored = await call('restore_assistant_prompt_version', {
      version_id: VERSION,
      confirm: true,
    });
    expect(writes(restored.sent)[0]).toMatchObject({
      method: 'POST',
      url: `https://crm.test/api/platform/v1/assistant/prompt-versions/${VERSION}/restore`,
    });
    const tested = await call('test_assistant', {
      model: 'anthropic/claude-haiku-5.5',
      confirm: true,
    });
    expect(writes(tested.sent)[0]).toMatchObject({
      method: 'POST',
      url: 'https://crm.test/api/platform/v1/assistant/test',
      body: { model: 'anthropic/claude-haiku-5.5' },
    });
  });

  it('create_assistant_document builds the body per type and checks required fields', async () => {
    const faq = await call('create_assistant_document', {
      source_type: 'faq',
      title: 'Perguntas',
      pairs: [{ question: 'Q?', answer: 'A.' }],
      audience: ['pro'],
      tags: ['planos'],
      confirm: true,
    });
    expect(writes(faq.sent)[0].body).toEqual({
      source_type: 'faq',
      title: 'Perguntas',
      pairs: [{ question: 'Q?', answer: 'A.' }],
      tags: ['planos'],
      audience: ['pro'],
    });
    const url = await call('create_assistant_document', {
      source_type: 'url',
      url: 'https://exemplo.com.br/ajuda',
      confirm: true,
    });
    expect(writes(url.sent)[0].body).toEqual({
      source_type: 'url',
      url: 'https://exemplo.com.br/ajuda',
    });
    const bad = await call('create_assistant_document', {
      source_type: 'faq',
      title: 'sem pares',
      confirm: true,
    });
    expect(bad.result.isError).toBe(true);
    expect(writes(bad.sent)).toEqual([]);
  });

  it('update_assistant_document needs a change; sends only what was given', async () => {
    const none = await call('update_assistant_document', {
      document_id: DOC,
      confirm: true,
    });
    expect(none.result.isError).toBe(true);
    expect(writes(none.sent)).toEqual([]);
    const done = await call('update_assistant_document', {
      document_id: DOC,
      is_enabled: false,
      confirm: true,
    });
    expect(writes(done.sent)[0]).toMatchObject({
      method: 'PATCH',
      url: `https://crm.test/api/platform/v1/assistant/knowledge/documents/${DOC}`,
      body: { is_enabled: false },
    });
  });

  it('delete_assistant_document confirmed: one DELETE of that document', async () => {
    const { result, sent } = await call('delete_assistant_document', {
      document_id: DOC,
      confirm: true,
    });
    expect(result.isError).toBeFalsy();
    expect(writes(sent)).toHaveLength(1);
    expect(writes(sent)[0]).toMatchObject({
      method: 'DELETE',
      url: `https://crm.test/api/platform/v1/assistant/knowledge/documents/${DOC}`,
    });
  });

  it('reads: search sends plan_code; threads by id or by filter; documents by id', async () => {
    const search = await call('search_assistant_knowledge', {
      query: 'como pago?',
      plan_code: 'pro',
    });
    expect(search.sent[0]).toMatchObject({
      method: 'POST',
      url: 'https://crm.test/api/platform/v1/assistant/knowledge/search',
      body: { query: 'como pago?', plan_code: 'pro' },
    });
    const one = await call('list_assistant_threads', { thread_id: THREAD });
    expect(one.sent[0].url).toBe(
      `https://crm.test/api/platform/v1/assistant/threads/${THREAD}`
    );
    const list = await call('list_assistant_threads', {
      escalated: true,
      limit: 20,
    });
    expect(list.sent[0].url).toBe(
      'https://crm.test/api/platform/v1/assistant/threads?escalated=true&limit=20'
    );
    const doc = await call('list_assistant_documents', { document_id: DOC });
    expect(doc.sent[0].url).toBe(
      `https://crm.test/api/platform/v1/assistant/knowledge/documents/${DOC}`
    );
  });

  it('with writes off, the assistant writes are not even listed', async () => {
    const { client } = await connect(false);
    const { tools } = await client.listTools();
    await client.close();
    const names = tools.map((t) => t.name);
    for (const name of ASSISTANT_WRITE) expect(names).not.toContain(name);
  });
});
