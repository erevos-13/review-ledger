import { parseArgs } from 'node:util';
import { parseBotList } from './core/bots.js';
import { type OutputFormat, OUTPUT_FORMATS, formatLedger } from './core/format.js';
import { buildLedger } from './core/ledger.js';
import { type Policy, checkPolicy } from './core/policy.js';
import { InputError, type PullRequest, parsePullRequestsJson } from './core/schema.js';
import { type CommandRunner, DEFAULT_LIMIT, execFileRunner, fetchMergedPrs, validateLimit } from './gh.js';
import { NAME, VERSION } from './version.js';

export const EXIT_OK = 0;
/** A --min-human / --max-bot-only policy was violated. */
export const EXIT_POLICY = 1;
/** Bad flags or bad input JSON. */
export const EXIT_USAGE = 2;
/** gh failed (not installed, not authenticated, network, rate limit). */
export const EXIT_RUNTIME = 3;

export interface CliIO {
  readStdin: () => Promise<string>;
  stdinIsTTY: boolean;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: Readonly<Record<string, string | undefined>>;
  runner?: CommandRunner;
}

export const USAGE = `Usage:
  gh pr list --state merged --search "merged:>=2026-12-01" --limit 500 \\
    --json number,author,reviews,comments | ${NAME} [options]
  ${NAME} --repo owner/name --since YYYY-MM-DD [--limit N] [options]

Measures how much of the merged PR flow a human actually reviewed.

Input:
  --repo <owner/name>     Fetch merged PRs with \`gh\` instead of reading stdin
  --since <YYYY-MM-DD>    Merged on or after this date (required with --repo)
  --limit <n>             Max PRs to fetch (default ${DEFAULT_LIMIT})

Classification:
  --bots <a,b,c>          Extra bot logins (merged with the BOTS env var)
  --bot-pattern <regex>   Bot login regex (default: \\[bot\\]$|-bot$, case-insensitive)

Output:
  --format <fmt>          table | json | markdown (default table)

Policy (exit code 1 when violated):
  --min-human <pct>       Minimum % of merged PRs with any human review
  --max-bot-only <pct>    Maximum % of merged PRs with bot review only

  -h, --help              Show this help
  -v, --version           Show version

Exit codes: 0 ok, 1 policy violated, 2 usage/input error, 3 gh failed.
`;

function parsePercent(flag: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value.trim() === '' || !Number.isFinite(n) || n < 0 || n > 100) {
    throw new InputError(`Invalid ${flag} "${value}": expected a number between 0 and 100`);
  }
  return n;
}

function parseFormat(value: string | undefined): OutputFormat {
  const f = (value ?? 'table') as OutputFormat;
  if (!OUTPUT_FORMATS.includes(f)) {
    throw new InputError(`Invalid --format "${value}": expected one of ${OUTPUT_FORMATS.join(', ')}`);
  }
  return f;
}

function parsePattern(value: string | undefined): RegExp | undefined {
  if (value === undefined) return undefined;
  try {
    return new RegExp(value, 'i');
  } catch (err) {
    throw new InputError(`Invalid --bot-pattern: ${(err as Error).message}`);
  }
}

export async function run(argv: readonly string[], io: CliIO): Promise<number> {
  let values: Record<string, string | boolean | undefined>;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      strict: true,
      allowPositionals: false,
      options: {
        repo: { type: 'string' },
        since: { type: 'string' },
        limit: { type: 'string' },
        bots: { type: 'string' },
        'bot-pattern': { type: 'string' },
        format: { type: 'string', short: 'f' },
        'min-human': { type: 'string' },
        'max-bot-only': { type: 'string' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    }));
  } catch (err) {
    io.stderr(`${NAME}: ${(err as Error).message}\n\n${USAGE}`);
    return EXIT_USAGE;
  }

  if (values.help) {
    io.stdout(USAGE);
    return EXIT_OK;
  }
  if (values.version) {
    io.stdout(`${VERSION}\n`);
    return EXIT_OK;
  }

  const str = (k: string): string | undefined => {
    const v = values[k];
    return typeof v === 'string' ? v : undefined;
  };

  let format: OutputFormat;
  let policy: Policy;
  let botPattern: RegExp | undefined;
  let limit: number | undefined;
  const repo = str('repo');
  const since = str('since');
  try {
    format = parseFormat(str('format'));
    policy = { minHuman: parsePercent('--min-human', str('min-human')), maxBotOnly: parsePercent('--max-bot-only', str('max-bot-only')) };
    botPattern = parsePattern(str('bot-pattern'));
    if (str('limit') !== undefined) {
      const raw = str('limit') as string;
      if (!/^\d+$/.test(raw)) throw new InputError(`Invalid --limit "${raw}": expected a positive integer`);
      limit = validateLimit(Number(raw));
    }
    if (repo === undefined && (since !== undefined || limit !== undefined)) {
      throw new InputError('--since and --limit only apply together with --repo');
    }
    if (repo !== undefined && since === undefined) {
      throw new InputError('--repo requires --since YYYY-MM-DD');
    }
  } catch (err) {
    io.stderr(`${NAME}: ${(err as Error).message}\n`);
    return EXIT_USAGE;
  }

  const bots = [...parseBotList(io.env.BOTS), ...parseBotList(str('bots'))];

  let prs: PullRequest[];
  try {
    if (repo !== undefined && since !== undefined) {
      prs = await fetchMergedPrs({ repo, since, limit: limit ?? DEFAULT_LIMIT }, io.runner ?? execFileRunner);
    } else {
      if (io.stdinIsTTY) {
        io.stderr(`${NAME}: no input. Pipe gh JSON on stdin or pass --repo and --since.\n\n${USAGE}`);
        return EXIT_USAGE;
      }
      prs = parsePullRequestsJson(await io.readStdin());
    }
  } catch (err) {
    io.stderr(`${NAME}: ${(err as Error).message}\n`);
    return err instanceof InputError ? EXIT_USAGE : EXIT_RUNTIME;
  }

  const ledger = buildLedger(prs, { bots, botPattern });
  const violations = checkPolicy(ledger, policy);
  io.stdout(formatLedger(ledger, format, { repo, since, violations }));
  return violations.length ? EXIT_POLICY : EXIT_OK;
}
