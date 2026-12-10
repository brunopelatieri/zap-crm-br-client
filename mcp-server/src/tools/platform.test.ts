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

const ACCOUNT = '11111111-1111-4111-8111-111111111111';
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
    const data = url.includes('/requests/')
      ? {
          request: {
            id: REQUEST,
            status: 'pending',
            accounts: { name: 'Loja da Ana' },
            plans: { code: 'pro' },
          },
        }
      : url.includes('/accounts/')
        ? { account: { accountId: ACCOUNT, accountName: 'Loja da Ana' } }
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
      [...PLATFORM_READ, ...PLATFORM_WRITE].sort()
    );
  });

  it('writes off: only the reads are listed, all read-only', async () => {
    const { client } = await connect(false);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name).sort()).toEqual(PLATFORM_READ);
    for (const tool of tools) expect(tool.annotations?.readOnlyHint).toBe(true);
  });

  it('writes on: account writes are destructive and expose both gate fields', async () => {
    const { client } = await connect(true);
    const { tools } = await client.listTools();
    await client.close();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [...PLATFORM_READ, ...PLATFORM_WRITE].sort()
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

describe('A-19: the platform toolset never deletes an account, user or member', () => {
  const DELETE_WORD = /delete|remove|destroy|purge|erase|drop|wipe/i;

  it('no tool name or title says delete', () => {
    for (const tool of platformTools) {
      expect(tool.name, tool.name).not.toMatch(DELETE_WORD);
      expect(String(tool.annotations.title), tool.name).not.toMatch(
        DELETE_WORD
      );
    }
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

  it('no tool ever sends an HTTP DELETE, even fully confirmed', async () => {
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
    };
    for (const tool of platformTools) {
      const result = (await client.callTool({
        name: tool.name,
        arguments: {
          ...args[tool.name],
          ...(tool.category === 'write'
            ? { confirm: true, expected_account_name: 'Loja da Ana' }
            : {}),
        },
      })) as CallToolResult;
      expect(result.isError, `${tool.name}: ${textOf(result)}`).toBeFalsy();
    }
    await client.close();
    expect(sent.length).toBeGreaterThan(0);
    for (const s of sent) {
      expect(s.method).not.toBe('DELETE');
      expect(s.url.startsWith('https://crm.test/api/platform/v1/')).toBe(true);
      expect(s.auth).toBe(`Bearer ${KEY}`);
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
