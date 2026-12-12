import { execFile } from 'node:child_process';
import { InputError, type PullRequest, parsePullRequestsJson } from './core/schema.js';

/**
 * Runs an executable with an argument vector. Never goes through a shell, so
 * arguments cannot inject commands. Injected in tests so they never hit the network.
 */
export type CommandRunner = (file: string, args: readonly string[]) => Promise<{ stdout: string; stderr?: string }>;

export const execFileRunner: CommandRunner = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      { encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          const detail = String(stderr || error.message).trim();
          const err = new GhError(
            (error as NodeJS.ErrnoException).code === 'ENOENT'
              ? `\`${file}\` not found. Install the GitHub CLI (https://cli.github.com) and run \`gh auth login\`.`
              : `\`${file} ${args.join(' ')}\` failed: ${detail}`,
          );
          reject(err);
          return;
        }
        resolve({ stdout, stderr });
      },
    );
  });

export class GhError extends Error {
  override name = 'GhError';
}

export interface FetchParams {
  /** owner/name */
  repo: string;
  /** YYYY-MM-DD, inclusive merge date lower bound */
  since: string;
  /** Max PRs to fetch. Default 500. */
  limit?: number;
}

export const DEFAULT_LIMIT = 500;
export const MAX_LIMIT = 10_000;

const REPO_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function validateRepo(repo: string): string {
  if (!REPO_RE.test(repo) || repo.endsWith('/.') || repo.endsWith('/..')) {
    throw new InputError(`Invalid --repo "${repo}": expected owner/name, e.g. vercel/next.js`);
  }
  return repo;
}

export function validateSince(since: string): string {
  const d = new Date(`${since}T00:00:00Z`);
  if (!DATE_RE.test(since) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== since) {
    throw new InputError(`Invalid --since "${since}": expected a calendar date as YYYY-MM-DD`);
  }
  return since;
}

export function validateLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw new InputError(`Invalid --limit "${limit}": expected an integer between 1 and ${MAX_LIMIT}`);
  }
  return limit;
}

/** argv for `gh pr list`, after validating every user-supplied value. */
export function buildGhArgs({ repo, since, limit = DEFAULT_LIMIT }: FetchParams): string[] {
  return [
    'pr',
    'list',
    '--repo',
    validateRepo(repo),
    '--state',
    'merged',
    '--search',
    `merged:>=${validateSince(since)}`,
    '--limit',
    String(validateLimit(limit)),
    '--json',
    'number,author,reviews,comments',
  ];
}

export async function fetchMergedPrs(
  params: FetchParams,
  runner: CommandRunner = execFileRunner,
  ghPath = 'gh',
): Promise<PullRequest[]> {
  const args = buildGhArgs(params);
  const { stdout } = await runner(ghPath, args);
  return parsePullRequestsJson(stdout);
}
