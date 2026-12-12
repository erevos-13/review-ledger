#!/usr/bin/env node
// stdout is the MCP channel: everything human-readable goes to stderr.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer } from './mcp-server.js';
import { NAME, VERSION } from './version.js';

async function main(): Promise<void> {
  const server = createServer({ env: process.env });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${NAME}-mcp ${VERSION} running on stdio`);

  const shutdown = async () => {
    await server.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err: unknown) => {
  console.error(`${NAME}-mcp: fatal: ${(err as Error)?.stack ?? String(err)}`);
  process.exit(1);
});
