import { describe, expect, it } from 'vitest';
import { analyzePr, classifyPr, hasHumanReview } from '../../src/core/classify.js';
import { comment, pr, review } from '../helpers.js';

describe('classifyPr branches', () => {
  it('none: no reviews and no comments', () => {
    expect(classifyPr(pr('alice'))).toBe('none');
  });

  it('silentOnly: human APPROVED with empty body', () => {
    expect(classifyPr(pr('alice', [review('bob', 'APPROVED', '')]))).toBe('silentOnly');
  });

  it('silentOnly: human APPROVED with whitespace-only body', () => {
    expect(classifyPr(pr('alice', [review('bob', 'APPROVED', '  \n ')]))).toBe('silentOnly');
  });

  it('silentOnly: human APPROVED with null body', () => {
    expect(classifyPr(pr('alice', [review('bob', 'APPROVED', null)]))).toBe('silentOnly');
  });

  it('substantive: APPROVED with a body', () => {
    expect(classifyPr(pr('alice', [review('bob', 'APPROVED', 'LGTM, nice')]))).toBe('substantive');
  });

  it('substantive: COMMENTED even with an empty body (inline comments live there)', () => {
    expect(classifyPr(pr('alice', [review('bob', 'COMMENTED', '')]))).toBe('substantive');
  });

  it('substantive: CHANGES_REQUESTED even with an empty body', () => {
    expect(classifyPr(pr('alice', [review('bob', 'CHANGES_REQUESTED', '')]))).toBe('substantive');
  });

  it('substantive: any non-APPROVED state counts (e.g. DISMISSED)', () => {
    expect(classifyPr(pr('alice', [review('bob', 'DISMISSED', '')]))).toBe('substantive');
  });

  it('substantive: a human thread comment with no review', () => {
    expect(classifyPr(pr('alice', [], [comment('bob', 'Why this timeout?')]))).toBe('substantive');
  });

  it('substantive wins over a silent approval in the same PR', () => {
    const p = pr('alice', [review('bob', 'APPROVED', ''), review('carol', 'COMMENTED', '')]);
    expect(classifyPr(p)).toBe('substantive');
  });

  it('botOnly: only bot reviews', () => {
    const p = pr('alice', [review('coderabbitai', 'COMMENTED', 'Walkthrough…'), review('release-bot', 'APPROVED')]);
    expect(classifyPr(p)).toBe('botOnly');
  });

  it('silentOnly beats botOnly when a human also approved', () => {
    const p = pr('alice', [review('coderabbitai', 'COMMENTED', 'Walkthrough…'), review('bob', 'APPROVED', '')]);
    expect(classifyPr(p)).toBe('silentOnly');
  });

  it('bot thread comments do not count as review at all', () => {
    expect(classifyPr(pr('alice', [], [comment('github-actions', '## Tests passed')]))).toBe('none');
  });
});

describe('self-review and author handling', () => {
  it('ignores the author reviewing their own PR', () => {
    expect(classifyPr(pr('alice', [review('alice', 'COMMENTED', 'note to self')]))).toBe('none');
  });

  it('ignores the author commenting on their own PR', () => {
    expect(classifyPr(pr('alice', [], [comment('alice', 'merging after CI')]))).toBe('none');
  });

  it('compares author and reviewer case-insensitively', () => {
    expect(classifyPr(pr('Alice', [review('alice', 'COMMENTED', '')]))).toBe('none');
  });

  it('self-review next to a bot review is botOnly', () => {
    const p = pr('alice', [review('alice', 'APPROVED', ''), review('copilot-pull-request-reviewer', 'COMMENTED', 'x')]);
    expect(classifyPr(p)).toBe('botOnly');
  });

  it('PRs authored by a GitHub App (app/ prefix) are classified on their reviewers', () => {
    expect(classifyPr(pr('app/dependabot', [review('bob', 'APPROVED', '')]))).toBe('silentOnly');
  });
});

describe('ghost accounts and null data', () => {
  it('ghost author (deleted user): every non-bot reviewer counts as human', () => {
    expect(classifyPr(pr(null, [review('bob', 'APPROVED', '')]))).toBe('silentOnly');
    expect(classifyPr(pr(null, [review('bob', 'COMMENTED', null)]))).toBe('substantive');
  });

  it('ghost reviewer is neither human nor bot', () => {
    expect(classifyPr(pr('alice', [review(null, 'COMMENTED', 'text')], [comment(null, 'hi')]))).toBe('none');
  });

  it('null comment bodies do not count as talk', () => {
    expect(classifyPr(pr('alice', [], [comment('bob', null)]))).toBe('none');
  });

  it('whitespace-only comments do not count as talk', () => {
    expect(classifyPr(pr('alice', [], [comment('bob', ' \n\t')]))).toBe('none');
  });
});

describe('extra bots', () => {
  it('an app account that looks like a human becomes a bot via opts.bots', () => {
    const p = pr('alice', [review('vercel', 'APPROVED', '')], [comment('vercel', 'Preview ready')]);
    expect(classifyPr(p)).toBe('substantive');
    expect(classifyPr(p, { bots: ['vercel'] })).toBe('botOnly');
  });
});

describe('hasHumanReview / analyzePr', () => {
  it('is true for silent approvals and thread comments, false otherwise', () => {
    expect(hasHumanReview(pr('alice', [review('bob')]))).toBe(true);
    expect(hasHumanReview(pr('alice', [], [comment('bob', 'q?')]))).toBe(true);
    expect(hasHumanReview(pr('alice', [review('coderabbitai', 'COMMENTED', 'x')]))).toBe(false);
    expect(hasHumanReview(pr('alice', [review('alice', 'COMMENTED', 'x')]))).toBe(false);
    expect(hasHumanReview(pr('alice'))).toBe(false);
  });

  it('reports reviewers and counts', () => {
    const p = pr(
      'alice',
      [review('bob', 'APPROVED', ''), review('bob', 'COMMENTED', ''), review('coderabbitai', 'COMMENTED', 'x')],
      [comment('carol', 'nit'), comment('github-actions', 'ok'), comment('alice', 'thanks')],
      42,
    );
    expect(analyzePr(p)).toEqual({
      number: 42,
      author: 'alice',
      classification: 'substantive',
      hasHumanReview: true,
      humanReviewers: ['bob', 'carol'],
      botReviewers: ['coderabbitai'],
      humanReviews: 2,
      humanComments: 1,
      botReviews: 1,
    });
  });

  it('reports a null author for ghost PRs', () => {
    expect(analyzePr(pr(null)).author).toBeNull();
  });
});
