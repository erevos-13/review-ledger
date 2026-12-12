import { type LedgerCounts, percentOf } from './ledger.js';

export interface Policy {
  /** Minimum share (0–100) of merged PRs that must have any human review. */
  minHuman?: number;
  /** Maximum share (0–100) of merged PRs that may have bot review only. */
  maxBotOnly?: number;
}

export interface Violation {
  rule: 'min-human' | 'max-bot-only';
  /** Threshold from the policy, in percent. */
  threshold: number;
  /** Measured value, in percent (unrounded). */
  actual: number;
  message: string;
}

const fmt = (x: number): string => `${Number.isInteger(x) ? x : x.toFixed(1)}%`;

/**
 * Check a ledger against a review policy. With zero merged PRs there is nothing
 * that shipped unreviewed, so no rule is violated.
 */
export function checkPolicy(ledger: LedgerCounts, policy: Policy = {}): Violation[] {
  const violations: Violation[] = [];
  if (ledger.merged === 0) return violations;

  if (policy.minHuman !== undefined) {
    const actual = percentOf(ledger.human, ledger.merged);
    if (actual < policy.minHuman) {
      violations.push({
        rule: 'min-human',
        threshold: policy.minHuman,
        actual,
        message: `any human review ${fmt(actual)} is below the minimum of ${fmt(policy.minHuman)}`,
      });
    }
  }

  if (policy.maxBotOnly !== undefined) {
    const actual = percentOf(ledger.botOnly, ledger.merged);
    if (actual > policy.maxBotOnly) {
      violations.push({
        rule: 'max-bot-only',
        threshold: policy.maxBotOnly,
        actual,
        message: `AI/bot review only ${fmt(actual)} is above the maximum of ${fmt(policy.maxBotOnly)}`,
      });
    }
  }

  return violations;
}
