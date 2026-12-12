import type { Actor } from './schema.js';

/**
 * Logins treated as automation out of the box. gh drops the `[bot]` suffix for
 * GitHub Apps ("github-actions", not "github-actions[bot]"), so they are listed by login.
 */
export const DEFAULT_BOTS: readonly string[] = Object.freeze([
  'github-actions',
  'dependabot',
  'renovate',
  'coderabbitai',
  'copilot-pull-request-reviewer',
]);

/** Logins ending in `[bot]` or `-bot` are automation. */
export const DEFAULT_BOT_PATTERN = /\[bot\]$|-bot$/i;

export interface BotOptions {
  /** Extra logins to treat as bots (e.g. app accounts that look like people). */
  bots?: readonly string[];
  /** Regex matched against the login. Defaults to DEFAULT_BOT_PATTERN. */
  botPattern?: RegExp;
  /** Include DEFAULT_BOTS. Defaults to true. */
  includeDefaultBots?: boolean;
}

export type BotMatcher = (actor: Actor | string | undefined) => boolean;

/**
 * Normalise a login for comparison: trim, lower-case (GitHub logins are
 * case-insensitive) and drop the `app/` prefix gh uses for GitHub App PR authors.
 */
export function normalizeLogin(login: string | null | undefined): string {
  return (login ?? '').trim().toLowerCase().replace(/^app\//, '');
}

/** Split a comma-separated list such as the BOTS env var or the --bots flag. */
export function parseBotList(value: string | null | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function loginOf(actor: Actor | string | undefined): string {
  if (typeof actor === 'string') return actor;
  return actor?.login ?? '';
}

export function createBotMatcher(opts: BotOptions = {}): BotMatcher {
  const names = new Set<string>();
  if (opts.includeDefaultBots !== false) for (const b of DEFAULT_BOTS) names.add(normalizeLogin(b));
  for (const b of opts.bots ?? []) {
    const n = normalizeLogin(b);
    if (n) names.add(n);
  }
  // Copy the regex without the g/y flags so .test() is stateless.
  const source = opts.botPattern ?? DEFAULT_BOT_PATTERN;
  const pattern = new RegExp(source.source, source.flags.replace(/[gy]/g, ''));

  return (actor) => {
    if (actor && typeof actor === 'object' && actor.is_bot === true) return true;
    const raw = loginOf(actor).trim();
    if (!raw) return false;
    const login = normalizeLogin(raw);
    return names.has(login) || pattern.test(raw) || pattern.test(login);
  };
}
