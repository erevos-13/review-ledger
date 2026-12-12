import { describe, expect, it } from 'vitest';
import { InputError, parsePullRequests, parsePullRequestsJson } from '../../src/core/schema.js';

describe('parsePullRequests', () => {
  it('accepts gh output and keeps unknown fields', () => {
    const [p] = parsePullRequests([
      { number: 7, author: { login: 'alice', is_bot: false, name: 'A' }, reviews: [], comments: [], extra: 1 },
    ]);
    expect(p).toMatchObject({ number: 7, author: { login: 'alice', name: 'A' }, extra: 1 });
  });

  it('defaults missing or null reviews/comments to []', () => {
    const [a, b] = parsePullRequests([
      { number: 1, author: null },
      { number: 2, author: { login: 'x' }, reviews: null, comments: null },
    ]);
    expect(a?.reviews).toEqual([]);
    expect(a?.comments).toEqual([]);
    expect(b?.reviews).toEqual([]);
  });

  it('accepts null bodies and null authors on reviews and comments', () => {
    expect(() =>
      parsePullRequests([
        {
          number: 1,
          author: null,
          reviews: [{ author: null, body: null, state: 'APPROVED' }],
          comments: [{ author: null, body: null }],
        },
      ]),
    ).not.toThrow();
  });

  it('rejects non-arrays and PRs without a number', () => {
    expect(() => parsePullRequests({ number: 1 })).toThrow(InputError);
    expect(() => parsePullRequests([{ author: null }])).toThrow(/0\.number/);
  });

  it('rejects reviews without a state', () => {
    expect(() => parsePullRequests([{ number: 1, author: null, reviews: [{ author: null, body: '' }] }])).toThrow(
      /0\.reviews\.0\.state/,
    );
  });
});

describe('parsePullRequestsJson', () => {
  it('reports invalid JSON as an InputError', () => {
    expect(() => parsePullRequestsJson('not json')).toThrow(InputError);
    expect(() => parsePullRequestsJson('not json')).toThrow(/not valid JSON/);
  });

  it('parses an empty list', () => {
    expect(parsePullRequestsJson('[]')).toEqual([]);
  });
});
