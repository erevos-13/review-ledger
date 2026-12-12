import { describe, expect, it } from 'vitest';
import { buildLedger, percentOf } from '../../src/core/ledger.js';
import { comment, pr, review } from '../helpers.js';

const sample = [
  pr('alice', [review('bob', 'COMMENTED', '')], [], 1), // substantive
  pr('alice', [review('bob', 'APPROVED', '')], [], 2), // silentOnly
  pr('alice', [review('carol', 'APPROVED', '')], [], 3), // silentOnly
  pr('alice', [review('coderabbitai', 'COMMENTED', 'x')], [], 4), // botOnly
  pr('alice', [], [comment('github-actions', 'ci')], 5), // none
  pr('alice', [], [comment('dave', 'question')], 6), // substantive
];

describe('buildLedger', () => {
  it('counts every category', () => {
    const l = buildLedger(sample);
    expect(l).toMatchObject({ merged: 6, human: 4, substantive: 2, silentOnly: 2, botOnly: 1, none: 1 });
  });

  it('keeps human = substantive + silentOnly and categories summing to merged', () => {
    const l = buildLedger(sample);
    expect(l.human).toBe(l.substantive + l.silentOnly);
    expect(l.substantive + l.silentOnly + l.botOnly + l.none).toBe(l.merged);
  });

  it('computes percentages rounded to one decimal', () => {
    expect(buildLedger(sample).percentages).toEqual({
      human: 66.7,
      substantive: 33.3,
      silentOnly: 33.3,
      botOnly: 16.7,
      none: 16.7,
    });
  });

  it('returns zeros, not NaN, for 0 PRs', () => {
    const l = buildLedger([]);
    expect(l).toEqual({
      merged: 0,
      human: 0,
      substantive: 0,
      silentOnly: 0,
      botOnly: 0,
      none: 0,
      percentages: { human: 0, substantive: 0, silentOnly: 0, botOnly: 0, none: 0 },
    });
    for (const v of Object.values(l.percentages)) expect(Number.isNaN(v)).toBe(false);
  });

  it('applies extra bots (BOTS env / --bots) across the whole ledger', () => {
    const prs = [
      pr('alice', [review('vercel', 'APPROVED', '')], [comment('vercel', 'Preview ready')], 1),
      pr('bob', [review('vercel', 'APPROVED', '')], [comment('vercel', 'Preview ready')], 2),
    ];
    expect(buildLedger(prs)).toMatchObject({ human: 2, substantive: 2, botOnly: 0 });
    expect(buildLedger(prs, { bots: ['vercel'] })).toMatchObject({ human: 0, substantive: 0, botOnly: 2 });
  });
});

describe('percentOf', () => {
  it('never divides by zero', () => {
    expect(percentOf(0, 0)).toBe(0);
    expect(percentOf(5, 0)).toBe(0);
    expect(percentOf(1, 4)).toBe(25);
  });
});
