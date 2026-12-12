import { describe, expect, it, vi } from 'vitest';
import { InputError } from '../src/core/schema.js';
import { type CommandRunner, buildGhArgs, fetchMergedPrs, validateRepo, validateSince } from '../src/gh.js';
import { readFixture } from './helpers.js';

describe('buildGhArgs', () => {
  it('builds the gh pr list argv from the post', () => {
    expect(buildGhArgs({ repo: 'vercel/next.js', since: '2026-12-01', limit: 50 })).toEqual([
      'pr',
      'list',
      '--repo',
      'vercel/next.js',
      '--state',
      'merged',
      '--search',
      'merged:>=2026-12-01',
      '--limit',
      '50',
      '--json',
      'number,author,reviews,comments',
    ]);
  });

  it('defaults --limit to 500', () => {
    expect(buildGhArgs({ repo: 'a/b', since: '2026-01-01' })).toContain('500');
  });

  it.each([
    'vercel',
    'vercel/next.js/extra',
    '-R/x',
    '--help/x',
    'a/b; rm -rf /',
    'a/$(whoami)',
    'a/b c',
    'a/..',
    '/b',
    'a/',
    `${'a'.repeat(40)}/b`,
  ])('rejects repo %j', (repo) => {
    expect(() => validateRepo(repo)).toThrow(InputError);
  });

  it.each(['vercel/next.js', 'erevos-13/review-ledger', 'a/b_c.d-e', 'A1/.github'])('accepts repo %s', (repo) => {
    expect(validateRepo(repo)).toBe(repo);
  });

  it.each(['2026-13-01', '2026-02-30', '26-12-01', '2026-12-1', 'yesterday', '2026-12-01 OR is:open', ''])(
    'rejects since %j',
    (since) => {
      expect(() => validateSince(since)).toThrow(InputError);
    },
  );

  it.each([0, -1, 1.5, 10_001, Number.NaN])('rejects limit %s', (limit) => {
    expect(() => buildGhArgs({ repo: 'a/b', since: '2026-12-01', limit })).toThrow(InputError);
  });
});

describe('fetchMergedPrs (mocked gh, no network)', () => {
  it('calls the injected runner with gh and the validated argv', async () => {
    const runner = vi.fn<CommandRunner>(async () => ({ stdout: readFixture('mixed.json') }));
    const prs = await fetchMergedPrs({ repo: 'acme/widgets', since: '2026-12-01', limit: 20 }, runner);
    expect(prs).toHaveLength(12);
    expect(runner).toHaveBeenCalledTimes(1);
    expect(runner).toHaveBeenCalledWith('gh', buildGhArgs({ repo: 'acme/widgets', since: '2026-12-01', limit: 20 }));
  });

  it('does not call gh when the arguments are invalid', async () => {
    const runner = vi.fn<CommandRunner>();
    await expect(fetchMergedPrs({ repo: 'bad repo', since: '2026-12-01' }, runner)).rejects.toThrow(InputError);
    expect(runner).not.toHaveBeenCalled();
  });

  it('propagates gh failures', async () => {
    const runner: CommandRunner = async () => {
      throw new Error('HTTP 403: API rate limit exceeded');
    };
    await expect(fetchMergedPrs({ repo: 'a/b', since: '2026-12-01' }, runner)).rejects.toThrow(/rate limit/);
  });

  it('rejects unexpected gh output', async () => {
    const runner: CommandRunner = async () => ({ stdout: '{"message":"Not Found"}' });
    await expect(fetchMergedPrs({ repo: 'a/b', since: '2026-12-01' }, runner)).rejects.toThrow(InputError);
  });
});
