import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it } from 'vitest';
import type { CommandRunner } from '../src/gh.js';
import { createServer } from '../src/mcp-server.js';
import { ROOT, readFixture } from './helpers.js';

const fixture = (name: string): unknown[] => JSON.parse(readFixture(name));

let cleanup: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const fn of cleanup) await fn();
  cleanup = [];
});

async function connect(runner?: CommandRunner, env: Record<string, string> = {}) {
  const server = createServer({ runner, env });
  const client = new Client({ name: 'review-ledger-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  cleanup.push(async () => {
    await client.close();
    await server.close();
  });
  return client;
}

const textOf = (r: CallToolResult, i = 0): string => {
  const block = r.content[i];
  if (block?.type !== 'text') throw new Error('expected a text block');
  return block.text;
};

describe('MCP server (in-memory transport)', () => {
  it('lists both tools with JSON schemas', async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['classify_prs', 'review_ledger']);

    const ledgerTool = tools.find((t) => t.name === 'review_ledger');
    expect(ledgerTool?.inputSchema.required).toEqual(expect.arrayContaining(['repo', 'since']));
    expect(Object.keys(ledgerTool?.inputSchema.properties ?? {})).toEqual(
      expect.arrayContaining(['repo', 'since', 'limit', 'bots', 'minHuman', 'maxBotOnly']),
    );
    expect(ledgerTool?.annotations?.readOnlyHint).toBe(true);

    const classifyTool = tools.find((t) => t.name === 'classify_prs');
    expect(classifyTool?.inputSchema.required).toEqual(['prs']);
    expect(classifyTool?.annotations?.openWorldHint).toBe(false);
  });

  it('classify_prs classifies gh JSON without touching the network', async () => {
    const runner: CommandRunner = async () => {
      throw new Error('classify_prs must not call gh');
    };
    const client = await connect(runner);
    const r = (await client.callTool({ name: 'classify_prs', arguments: { prs: fixture('mixed.json') } })) as CallToolResult;
    expect(r.isError).toBeFalsy();

    const body = JSON.parse(textOf(r));
    expect(body.ledger).toMatchObject({ merged: 12, human: 7, substantive: 4, silentOnly: 3, botOnly: 3, none: 2 });
    expect(body.prs).toHaveLength(12);
    expect(body.prs[0]).toMatchObject({ number: 101, author: 'alice', classification: 'substantive' });
    expect(r.structuredContent).toEqual(body);
  });

  it('classify_prs honours bots and the BOTS env', async () => {
    const prs = fixture('app-account-pitfall.json');
    const viaArg = (await (await connect()).callTool({
      name: 'classify_prs',
      arguments: { prs, bots: ['acme-cloud'] },
    })) as CallToolResult;
    const viaEnv = (await (await connect(undefined, { BOTS: 'acme-cloud' })).callTool({
      name: 'classify_prs',
      arguments: { prs },
    })) as CallToolResult;
    for (const r of [viaArg, viaEnv]) {
      expect(JSON.parse(textOf(r)).ledger).toMatchObject({ human: 3, substantive: 2, botOnly: 5 });
    }
  });

  it('classify_prs rejects invalid input', async () => {
    const client = await connect();
    const outcome = await client
      .callTool({ name: 'classify_prs', arguments: { prs: [{ author: null }] } })
      .then((r) => r as CallToolResult)
      .catch((err: Error) => ({ isError: true, content: [{ type: 'text' as const, text: err.message }] }));
    expect(outcome.isError).toBe(true);
    expect(textOf(outcome)).toMatch(/number/i);
  });

  it('review_ledger runs gh through the injected runner and returns markdown + JSON', async () => {
    const calls: Array<[string, readonly string[]]> = [];
    const client = await connect(async (file, args) => {
      calls.push([file, args]);
      return { stdout: readFixture('mixed.json') };
    });
    const r = (await client.callTool({
      name: 'review_ledger',
      arguments: { repo: 'acme/widgets', since: '2026-12-01', limit: 25, minHuman: 90 },
    })) as CallToolResult;

    expect(r.isError).toBeFalsy();
    expect(calls).toEqual([
      [
        'gh',
        [
          'pr',
          'list',
          '--repo',
          'acme/widgets',
          '--state',
          'merged',
          '--search',
          'merged:>=2026-12-01',
          '--limit',
          '25',
          '--json',
          'number,author,reviews,comments',
        ],
      ],
    ]);
    expect(textOf(r, 0)).toContain('### Review ledger — acme/widgets, merged since 2026-12-01');
    expect(textOf(r, 0)).toContain('`min-human`');
    const json = JSON.parse(textOf(r, 1));
    expect(json).toMatchObject({ repo: 'acme/widgets', since: '2026-12-01', merged: 12, human: 7 });
    expect(json.violations).toHaveLength(1);
    expect(r.structuredContent).toMatchObject({ merged: 12, violations: [{ rule: 'min-human' }] });
  });

  it('review_ledger reports gh failures as tool errors', async () => {
    const client = await connect(async () => {
      throw new Error('HTTP 403: API rate limit exceeded');
    });
    const r = (await client.callTool({
      name: 'review_ledger',
      arguments: { repo: 'acme/widgets', since: '2026-12-01' },
    })) as CallToolResult;
    expect(r.isError).toBe(true);
    expect(textOf(r)).toContain('rate limit');
  });

  it('review_ledger validates repo before calling gh', async () => {
    let called = false;
    const client = await connect(async () => {
      called = true;
      return { stdout: '[]' };
    });
    const outcome = await client
      .callTool({ name: 'review_ledger', arguments: { repo: 'acme/widgets; rm -rf /', since: '2026-12-01' } })
      .then((r) => r as CallToolResult)
      .catch((err: Error) => ({ isError: true, content: [{ type: 'text' as const, text: err.message }] }));
    expect(outcome.isError).toBe(true);
    expect(called).toBe(false);
  });
});

describe('MCP server (built bin over stdio)', () => {
  it('speaks MCP on stdout and logs only to stderr', async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(ROOT, 'dist', 'mcp.js')],
      stderr: 'pipe',
    });
    let stderr = '';
    transport.stderr?.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    const client = new Client({ name: 'review-ledger-stdio-test', version: '0.0.0' });
    await client.connect(transport);
    cleanup.push(() => client.close());

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['classify_prs', 'review_ledger']);

    const r = (await client.callTool({
      name: 'classify_prs',
      arguments: { prs: fixture('edge-cases.json') },
    })) as CallToolResult;
    expect(JSON.parse(textOf(r)).ledger).toMatchObject({ merged: 8, human: 3, none: 5 });
    expect(stderr).toContain('running on stdio');
  });
});
