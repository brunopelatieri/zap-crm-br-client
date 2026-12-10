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
import { PlatformClient } from './platform-client.js';
import { registerTools } from './tools/index.js';
import { registerPlatformTools } from './tools/platform.js';
import { PACKAGE, VERSION } from './version.js';

async function main(): Promise<void> {
  const config = loadConfig();

  const server = new McpServer({ name: PACKAGE.name, version: VERSION });
  // Account tools only with an account key; the platform toolset (SPEC
  // 091 F4a) only with a platform key. Either may be absent, not both.
  const tools = config.apiKey
    ? registerTools(
        server,
        new WacrmClient({ ...config, apiKey: config.apiKey }),
        config
      )
    : [];
  const platformTools = config.platform
    ? registerPlatformTools(
        server,
        new PlatformClient({ ...config, platformKey: config.platform.key }),
        config.platform
      )
    : [];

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
      `${tools.length} tool(s)` +
      (config.platform
        ? `; platform toolset: ${platformTools.length} tool(s), writes ` +
          (config.platform.enableWrites ? 'ON' : 'off')
        : '')
  );
}

main().catch((err) => {
  console.error(
    `Failed to start ZAP CRM BR MCP server: ${(err as Error).message}`
  );
  process.exit(1);
});
