import { type BotMatcher, type BotOptions, createBotMatcher, loginOf, normalizeLogin } from './bots.js';
import type { Comment, PullRequest, Review } from './schema.js';

/**
 * - substantive: a human (not the author, not a bot) wrote something — a review body,
 *   a non-APPROVED review (COMMENTED / CHANGES_REQUESTED usually carries inline comments),
 *   or a non-empty thread comment.
 * - silentOnly: a human approved, but wrote nothing.
 * - botOnly: no human review, at least one bot review.
 * - none: no review at all.
 */
export type Classification = 'substantive' | 'silentOnly' | 'botOnly' | 'none';

export const CLASSIFICATIONS: readonly Classification[] = ['substantive', 'silentOnly', 'botOnly', 'none'];

export interface ClassifyOptions extends BotOptions {
  /** Prebuilt matcher; takes precedence over the BotOptions fields. */
  isBot?: BotMatcher;
}

export interface PrAnalysis {
  number: number;
  author: string | null;
  classification: Classification;
  hasHumanReview: boolean;
  /** Distinct human reviewers (excludes the author and bots). */
  humanReviewers: string[];
  /** Distinct bot reviewers. */
  botReviewers: string[];
  humanReviews: number;
  humanComments: number;
  botReviews: number;
}

export function resolveMatcher(opts: ClassifyOptions = {}): BotMatcher {
  return opts.isBot ?? createBotMatcher(opts);
}

const text = (s: string | null | undefined): string => (s ?? '').trim();
const uniq = (xs: string[]): string[] => [...new Set(xs)];

export function analyzePr(pr: PullRequest, opts: ClassifyOptions = {}): PrAnalysis {
  const isBot = resolveMatcher(opts);
  const me = normalizeLogin(pr.author?.login);
  const isHuman = (actor: Review['author'] | Comment['author']): boolean => {
    const login = normalizeLogin(actor?.login);
    return login !== '' && login !== me && !isBot(actor ?? undefined);
  };

  const reviews = pr.reviews ?? [];
  const comments = pr.comments ?? [];
  const human = reviews.filter((r) => isHuman(r.author));
  const talk = comments.filter((c) => isHuman(c.author) && text(c.body) !== '');
  const bots = reviews.filter((r) => isBot(r.author ?? undefined));

  const wrote = talk.length > 0 || human.some((r) => text(r.body) !== '' || r.state !== 'APPROVED');
  const hasHumanReview = human.length > 0 || talk.length > 0;

  let classification: Classification;
  if (wrote) classification = 'substantive';
  else if (human.length) classification = 'silentOnly';
  else if (bots.length) classification = 'botOnly';
  else classification = 'none';

  return {
    number: pr.number,
    author: pr.author?.login ?? null,
    classification,
    hasHumanReview,
    humanReviewers: uniq([...human, ...talk].map((x) => loginOf(x.author ?? undefined))),
    botReviewers: uniq(bots.map((r) => loginOf(r.author ?? undefined))),
    humanReviews: human.length,
    humanComments: talk.length,
    botReviews: bots.length,
  };
}

export function classifyPr(pr: PullRequest, opts: ClassifyOptions = {}): Classification {
  return analyzePr(pr, opts).classification;
}

/** True when a human other than the author reviewed or commented on the PR. */
export function hasHumanReview(pr: PullRequest, opts: ClassifyOptions = {}): boolean {
  return analyzePr(pr, opts).hasHumanReview;
}
