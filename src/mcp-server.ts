import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { parseBotList } from './core/bots.js';
import { analyzePr } from './core/classify.js';
import { formatJson, formatMarkdown } from './core/format.js';
import { buildLedger } from './core/ledger.js';
import { checkPolicy } from './core/policy.js';
import { ActorSchema, CommentSchema, ReviewSchema, parsePullRequests } from './core/schema.js';
import { type CommandRunner, DEFAULT_LIMIT, MAX_LIMIT, execFileRunner, fetchMergedPrs } from './gh.js';
import { NAME, VERSION } from './version.js';

export interface ServerDeps {
  /** Runs `gh`. Injected in tests so nothing hits the network. */
  runner?: CommandRunner;
  env?: Readonly<Record<string, string | undefined>>;
}

/** Tool-facing PR schema: same shape as gh output, without transforms so it maps cleanly to JSON Schema. */
const PrInputSchema = z.looseObject({
  number: z.number().int(),
  author: ActorSchema,
  reviews: z.array(ReviewSchema).nullish(),
  comments: z.array(CommentSchema).nullish(),
});

const percent = z.number().min(0).max(100);
const botsField = z
  .array(z.string().min(1).max(100))
  .max(500)
  .optional()
  .describe('Extra logins to treat as bots, e.g. app accounts that post like people');

export const reviewLedgerInput = {
  repo: z
    .string()
    .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/, 'expected owner/name')
    .describe('GitHub repository as owner/name, e.g. vercel/next.js'),
  since: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'expected YYYY-MM-DD')
    .describe('Count PRs merged on or after this date (YYYY-MM-DD)'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_LIMIT)
    .optional()
    .describe(`Max merged PRs to fetch (default ${DEFAULT_LIMIT})`),
  bots: botsField,
  minHuman: percent.optional().describe('Policy: minimum % of merged PRs with any human review'),
  maxBotOnly: percent.optional().describe('Policy: maximum % of merged PRs with bot review only'),
};

export const classifyPrsInput = {
  prs: z
    .array(PrInputSchema)
    .max(MAX_LIMIT)
    .describe('PRs as returned by `gh pr list --json number,author,reviews,comments`'),
  bots: botsField,
};

function errorResult(err: unknown): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: (err as Error)?.message ?? String(err) }] };
}

export function createServer(deps: ServerDeps = {}): McpServer {
  const runner = deps.runner ?? execFileRunner;
  const envBots = parseBotList((deps.env ?? process.env).BOTS);

  const server = new McpServer({ name: NAME, version: VERSION });

  server.registerTool(
    'review_ledger',
    {
      title: 'Review ledger for a GitHub repo',
      description:
        'Fetch merged PRs with the GitHub CLI and report how many got any human review, how many a human wrote something on, ' +
        'silent approvals, bot-only reviews and no review. Returns a markdown summary and the ledger as JSON.',
      inputSchema: reviewLedgerInput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ repo, since, limit, bots, minHuman, maxBotOnly }) => {
      try {
        const prs = await fetchMergedPrs({ repo, since, limit: limit ?? DEFAULT_LIMIT }, runner);
        const ledger = buildLedger(prs, { bots: [...envBots, ...(bots ?? [])] });
        const violations = checkPolicy(ledger, { minHuman, maxBotOnly });
        const ctx = { repo, since, violations };
        return {
          content: [
            { type: 'text', text: formatMarkdown(ledger, ctx) },
            { type: 'text', text: formatJson(ledger, ctx) },
          ],
          structuredContent: { repo, since, ...ledger, violations },
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    'classify_prs',
    {
      title: 'Classify PRs by review depth',
      description:
        'Classify gh-shaped PR JSON without any network access. Each PR is substantive (a human wrote something), ' +
        'silentOnly (human approval with no words), botOnly or none. Also returns the aggregate ledger.',
      inputSchema: classifyPrsInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ prs, bots }) => {
      try {
        const parsed = parsePullRequests(prs);
        const opts = { bots: [...envBots, ...(bots ?? [])] };
        const result = { ledger: buildLedger(parsed, opts), prs: parsed.map((pr) => analyzePr(pr, opts)) };
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}
