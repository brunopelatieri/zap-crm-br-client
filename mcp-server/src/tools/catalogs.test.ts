import { describe, expect, it, vi } from 'vitest';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { WacrmClient } from '../client.js';
import { catalogTools } from './catalogs.js';

async function connect() {
  const urls: string[] = [];
  const fetchMock = vi.fn(async (input: URL | string, init?: RequestInit) => {
    urls.push(`${init?.method ?? 'GET'} ${String(input)}`);
    return new Response(JSON.stringify({ data: [{ id: 'x' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  const api = new WacrmClient(
    { baseUrl: 'https://crm.test', apiKey: 'k' },
    { fetch: fetchMock as unknown as typeof fetch }
  );
  for (const tool of catalogTools) tool.register(server, api);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await client.connect(clientSide);
  const call = async (name: string, args: Record<string, unknown> = {}) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { call, urls, close: () => client.close() };
}

describe('account catalogues (P-17)', () => {
  it('are read-only and in every toolset except core', () => {
    expect(catalogTools.map((t) => t.name).sort()).toEqual([
      'list_custom_fields',
      'list_members',
      'list_pipelines',
      'list_tags',
      'list_templates',
    ]);
    for (const t of catalogTools) {
      expect(t.category, t.name).toBe('read');
      expect(t.annotations.readOnlyHint, t.name).toBe(true);
      expect([...t.toolsets].sort(), t.name).toEqual([
        'agent',
        'automations',
        'broadcasts',
        'contacts',
        'flows',
        'forms',
      ]);
    }
  });

  it('each tool GETs its endpoint and returns the data', async () => {
    const { call, urls, close } = await connect();
    const results = [
      await call('list_templates'),
      await call('list_templates', { channel_id: 'ch-1' }),
      await call('list_tags'),
      await call('list_custom_fields'),
      await call('list_pipelines'),
      await call('list_members'),
    ];
    await close();
    for (const r of results) {
      expect(r.isError).toBeFalsy();
      expect(
        r.content?.[0]?.type === 'text' ? r.content[0].text : ''
      ).toContain('"id": "x"');
    }
    expect(urls).toEqual([
      'GET https://crm.test/api/v1/templates',
      'GET https://crm.test/api/v1/templates?channel_id=ch-1',
      'GET https://crm.test/api/v1/tags',
      'GET https://crm.test/api/v1/custom-fields',
      'GET https://crm.test/api/v1/pipelines',
      'GET https://crm.test/api/v1/members',
    ]);
  });
});
