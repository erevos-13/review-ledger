import { describe, expect, it } from 'vitest';
import type { LedgerCounts } from '../../src/core/ledger.js';
import { checkPolicy } from '../../src/core/policy.js';

const counts = (c: Partial<LedgerCounts>): LedgerCounts => ({
  merged: 10,
  human: 0,
  substantive: 0,
  silentOnly: 0,
  botOnly: 0,
  none: 0,
  ...c,
});

describe('checkPolicy', () => {
  it('returns no violations without a policy', () => {
    expect(checkPolicy(counts({ human: 0, botOnly: 10 }))).toEqual([]);
  });

  it('flags any-human review below --min-human', () => {
    const v = checkPolicy(counts({ human: 6 }), { minHuman: 80 });
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ rule: 'min-human', threshold: 80, actual: 60 });
    expect(v[0]?.message).toBe('any human review 60% is below the minimum of 80%');
  });

  it('passes when exactly at --min-human', () => {
    expect(checkPolicy(counts({ human: 8 }), { minHuman: 80 })).toEqual([]);
  });

  it('flags bot-only above --max-bot-only', () => {
    const v = checkPolicy(counts({ human: 10, botOnly: 3 }), { maxBotOnly: 20 });
    expect(v).toEqual([
      {
        rule: 'max-bot-only',
        threshold: 20,
        actual: 30,
        message: 'AI/bot review only 30% is above the maximum of 20%',
      },
    ]);
  });

  it('passes when exactly at --max-bot-only', () => {
    expect(checkPolicy(counts({ botOnly: 2 }), { maxBotOnly: 20 })).toEqual([]);
  });

  it('reports both rules at once', () => {
    const v = checkPolicy(counts({ human: 1, botOnly: 9 }), { minHuman: 50, maxBotOnly: 10 });
    expect(v.map((x) => x.rule)).toEqual(['min-human', 'max-bot-only']);
  });

  it('uses unrounded shares and formats fractions', () => {
    const v = checkPolicy({ ...counts({ human: 2 }), merged: 3 }, { minHuman: 66.7 });
    expect(v[0]?.actual).toBeCloseTo(66.6667, 3);
    expect(v[0]?.message).toBe('any human review 66.7% is below the minimum of 66.7%');
  });

  it('never violates with 0 merged PRs', () => {
    expect(checkPolicy(counts({ merged: 0 }), { minHuman: 100, maxBotOnly: 0 })).toEqual([]);
  });
});
