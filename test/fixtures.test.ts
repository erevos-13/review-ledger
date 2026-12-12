import { describe, expect, it } from 'vitest';
import { analyzePr } from '../src/core/classify.js';
import { formatTable } from '../src/core/format.js';
import { buildLedger } from '../src/core/ledger.js';
import { loadFixture } from './helpers.js';

const byNumber = (name: string, opts = {}) =>
  Object.fromEntries(loadFixture(name).map((p) => [p.number, analyzePr(p, opts).classification]));

describe('fixture: mixed.json (realistic team repo)', () => {
  it('classifies every PR', () => {
    expect(byNumber('mixed.json')).toEqual({
      101: 'substantive', // COMMENTED review, empty body
      102: 'silentOnly', // empty-body approval
      103: 'botOnly', // coderabbitai only
      104: 'none', // dependabot PR, only CI comment
      105: 'substantive', // CHANGES_REQUESTED then APPROVED
      106: 'substantive', // approval with a body
      107: 'botOnly', // self-review ignored + copilot reviewer
      108: 'substantive', // thread comment only
      109: 'silentOnly', // renovate PR approved silently
      110: 'botOnly', // release-bot (regex)
      111: 'none', // nothing at all
      112: 'silentOnly', // author's own comment ignored, bot review, silent approval
    });
  });

  it('aggregates the ledger', () => {
    expect(buildLedger(loadFixture('mixed.json'))).toEqual({
      merged: 12,
      human: 7,
      substantive: 4,
      silentOnly: 3,
      botOnly: 3,
      none: 2,
      percentages: { human: 58.3, substantive: 33.3, silentOnly: 25, botOnly: 25, none: 16.7 },
    });
  });
});

describe('fixture: app-account-pitfall.json ("the app account looks like a human")', () => {
  const prs = loadFixture('app-account-pitfall.json');

  it('reports 100% human-written review before the bot list is fixed', () => {
    const l = buildLedger(prs);
    expect(l).toMatchObject({ merged: 8, human: 8, substantive: 8, silentOnly: 0, botOnly: 0, none: 0 });
    expect(formatTable(l)).toContain('human wrote something:      100%');
  });

  it('reports the real picture once the app account is listed as a bot', () => {
    const l = buildLedger(prs, { bots: ['acme-cloud'] });
    expect(l).toMatchObject({ merged: 8, human: 3, substantive: 2, silentOnly: 1, botOnly: 5, none: 0 });
    expect(byNumber('app-account-pitfall.json', { bots: ['acme-cloud'] })).toEqual({
      2001: 'botOnly',
      2002: 'botOnly',
      2003: 'botOnly',
      2004: 'botOnly',
      2005: 'silentOnly',
      2006: 'substantive',
      2007: 'substantive',
      2008: 'botOnly',
    });
  });
});

describe('fixture: edge-cases.json (ghosts, nulls, missing fields)', () => {
  it('classifies without throwing', () => {
    expect(byNumber('edge-cases.json')).toEqual({
      301: 'silentOnly', // ghost author, approval with null body
      302: 'none', // ghost reviewer
      303: 'none', // reviews/comments null
      304: 'none', // whitespace-only comment
      305: 'none', // self-review with different login casing
      306: 'none', // reviews/comments keys missing
      307: 'substantive', // ghost author, COMMENTED review with null body
      308: 'silentOnly', // null-body comment ignored
    });
  });

  it('aggregates the ledger', () => {
    expect(buildLedger(loadFixture('edge-cases.json'))).toMatchObject({
      merged: 8,
      human: 3,
      substantive: 1,
      silentOnly: 2,
      botOnly: 0,
      none: 5,
    });
  });
});

describe('fixture: empty.json', () => {
  it('produces an all-zero ledger', () => {
    expect(buildLedger(loadFixture('empty.json')).percentages).toEqual({
      human: 0,
      substantive: 0,
      silentOnly: 0,
      botOnly: 0,
      none: 0,
    });
  });
});
