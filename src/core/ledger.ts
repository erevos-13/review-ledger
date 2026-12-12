import { type ClassifyOptions, analyzePr, resolveMatcher } from './classify.js';
import type { PullRequest } from './schema.js';

export interface LedgerCounts {
  merged: number;
  /** PRs with any human review or human comment (= substantive + silentOnly). */
  human: number;
  substantive: number;
  silentOnly: number;
  botOnly: number;
  none: number;
}

export type LedgerPercentages = Omit<LedgerCounts, 'merged'>;

export interface Ledger extends LedgerCounts {
  /** Share of merged PRs, 0–100, rounded to one decimal. All 0 when merged is 0. */
  percentages: LedgerPercentages;
}

/** 100 * n / total, never NaN (0 when total is 0). Unrounded. */
export function percentOf(n: number, total: number): number {
  return total > 0 ? (100 * n) / total : 0;
}

const round1 = (x: number): number => Math.round(x * 10) / 10;

export function buildLedger(prs: readonly PullRequest[], opts: ClassifyOptions = {}): Ledger {
  const isBot = resolveMatcher(opts);
  const t: LedgerCounts = { merged: prs.length, human: 0, substantive: 0, silentOnly: 0, botOnly: 0, none: 0 };

  for (const pr of prs) {
    const a = analyzePr(pr, { isBot });
    if (a.hasHumanReview) t.human++;
    t[a.classification]++;
  }

  const p = (n: number) => round1(percentOf(n, t.merged));
  return {
    ...t,
    percentages: {
      human: p(t.human),
      substantive: p(t.substantive),
      silentOnly: p(t.silentOnly),
      botOnly: p(t.botOnly),
      none: p(t.none),
    },
  };
}
