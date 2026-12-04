#!/usr/bin/env node
// ============================================================
// ZAP CRM BR MCP server — entry point.
//
// A stdio Model Context Protocol server that exposes the ZAP CRM BR
// public API (`/api/v1`) as MCP tools, so an MCP client (Claude
// Desktop, Cursor, etc.) can drive a self-hosted WhatsApp CRM in
// natural language. Derived from the wacrm MCP server by ArnasDon
// (https://github.com/ArnasDon/wacrm).
//
// Transport is stdio: logs MUST go to stderr, never stdout (stdout
// is the protocol channel). Configuration comes from the environment
// — see .env.example / README.md.
// ============================================================

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadConfig } from './config.js';
import { WacrmClient } from './client.js';
import { registerTools } from './tools/index.js';
import { PACKAGE, VERSION } from './version.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new WacrmClient(config);

  const server = new McpServer({ name: PACKAGE.name, version: VERSION });
  const tools = registerTools(server, client, config);

  const transport = new StdioServerTransport();
  await server.connect(transport);

  const optIns = Object.entries(config.optIns)
    .filter(([, on]) => on)
    .map(([name]) => name);

  // Stderr only — stdout is reserved for the MCP protocol.
  console.error(
    `ZAP CRM BR MCP server v${VERSION} ready — instance ${config.baseUrl}, ` +
      `toolsets: ${[...config.toolsets].join(', ')}, ` +
      `opt-ins: ${optIns.length > 0 ? optIns.join(', ') : 'none (read-only)'}, ` +
      `${tools.length} tool(s)`
  );
}

main().catch((err) => {
  console.error(
    `Failed to start ZAP CRM BR MCP server: ${(err as Error).message}`
  );
  process.exit(1);
});
