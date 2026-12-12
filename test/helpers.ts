import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { type PullRequest, parsePullRequests } from '../src/core/schema.js';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const fixturePath = (name: string): string => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
export const readFixture = (name: string): string => readFileSync(fixturePath(name), 'utf8');
export const loadFixture = (name: string): PullRequest[] => parsePullRequests(JSON.parse(readFixture(name)));

type State = 'APPROVED' | 'COMMENTED' | 'CHANGES_REQUESTED' | 'DISMISSED' | 'PENDING';

export const review = (login: string | null, state: State = 'APPROVED', body: string | null = '') => ({
  author: login === null ? null : { login },
  body,
  state,
});

export const comment = (login: string | null, body: string | null) => ({
  author: login === null ? null : { login },
  body,
});

/** Build a minimal gh-shaped PR and run it through the real schema. */
export function pr(
  author: string | null,
  reviews: ReturnType<typeof review>[] = [],
  comments: ReturnType<typeof comment>[] = [],
  number = 1,
): PullRequest {
  const [validated] = parsePullRequests([
    { number, author: author === null ? null : { login: author }, reviews, comments },
  ]);
  return validated as PullRequest;
}
