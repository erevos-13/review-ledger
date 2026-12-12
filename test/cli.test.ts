import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type CliIO, EXIT_OK, EXIT_POLICY, EXIT_RUNTIME, EXIT_USAGE, run } from '../src/cli-main.js';
import type { CommandRunner } from '../src/gh.js';
import { ROOT, fixturePath, readFixture } from './helpers.js';

const CLI = join(ROOT, 'dist', 'cli.js');

interface Result {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Spawn the built CLI. `gh` resolves to a fake script, so nothing touches the network. */
function cli(args: string[], opts: { input?: string; env?: Record<string, string> } = {}): Result {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    input: opts.input ?? '',
    encoding: 'utf8',
    env: { ...process.env, BOTS: '', ...opts.env, PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ''}` },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

let fakeBin = '';
let ghLog = '';

beforeAll(() => {
  fakeBin = mkdtempSync(join(tmpdir(), 'review-ledger-fake-gh-'));
  ghLog = join(fakeBin, 'gh-args.json');
  const script = `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync(${JSON.stringify(ghLog)}, JSON.stringify(process.argv.slice(2)));
if (process.env.FAKE_GH_FAIL) { process.stderr.write(process.env.FAKE_GH_FAIL + '\\n'); process.exit(1); }
process.stdout.write(fs.readFileSync(process.env.FAKE_GH_FIXTURE, 'utf8'));
`;
  writeFileSync(join(fakeBin, 'gh'), script);
  chmodSync(join(fakeBin, 'gh'), 0o755);
});

afterAll(() => {
  rmSync(fakeBin, { recursive: true, force: true });
});

describe('built CLI: stdin input', () => {
  it('prints the ledger table for a gh fixture', () => {
    const r = cli([], { input: readFixture('mixed.json') });
    expect(r.code).toBe(EXIT_OK);
    expect(r.stderr).toBe('');
    expect(r.stdout).toBe(
      [
        'merged PRs:                 12',
        'any human review:           58%',
        'human wrote something:      33%',
        'silent human approval only: 25%',
        'AI/bot review only:         25%',
        'no review at all:           17%',
        '',
      ].join('\n'),
    );
  });

  it('emits JSON with --format json', () => {
    const r = cli(['--format', 'json'], { input: readFixture('mixed.json') });
    expect(r.code).toBe(EXIT_OK);
    expect(JSON.parse(r.stdout)).toMatchObject({ merged: 12, human: 7, substantive: 4, violations: [] });
  });

  it('emits markdown with --format markdown', () => {
    const r = cli(['--format', 'markdown'], { input: readFixture('mixed.json') });
    expect(r.code).toBe(EXIT_OK);
    expect(r.stdout).toContain('| any human review | 7 | 58% |');
  });

  it('extends the bot list with --bots and the BOTS env var', () => {
    const input = readFixture('app-account-pitfall.json');
    expect(cli([], { input }).stdout).toContain('human wrote something:      100%');
    for (const r of [cli(['--bots', 'acme-cloud'], { input }), cli([], { input, env: { BOTS: 'acme-cloud' } })]) {
      expect(r.code).toBe(EXIT_OK);
      expect(r.stdout).toContain('human wrote something:      25%');
      expect(r.stdout).toContain('AI/bot review only:         63%');
    }
  });

  it('handles an empty list without NaN', () => {
    const r = cli([], { input: '[]' });
    expect(r.code).toBe(EXIT_OK);
    expect(r.stdout).not.toContain('NaN');
  });
});

describe('built CLI: policy exit codes', () => {
  const input = readFixture('mixed.json');

  it('exits 1 when --min-human is violated', () => {
    const r = cli(['--min-human', '90'], { input });
    expect(r.code).toBe(EXIT_POLICY);
    expect(r.stdout).toContain('policy violations:');
    expect(r.stdout).toContain('min-human: any human review 58.3% is below the minimum of 90%');
  });

  it('exits 0 when --min-human is met', () => {
    expect(cli(['--min-human', '50'], { input }).code).toBe(EXIT_OK);
  });

  it('exits 1 when --max-bot-only is violated, and reports it in JSON', () => {
    const r = cli(['--max-bot-only', '10', '--format', 'json'], { input });
    expect(r.code).toBe(EXIT_POLICY);
    expect(JSON.parse(r.stdout).violations).toEqual([
      expect.objectContaining({ rule: 'max-bot-only', threshold: 10, actual: 25 }),
    ]);
  });

  it('exits 0 when both thresholds are met', () => {
    expect(cli(['--min-human', '58', '--max-bot-only', '25'], { input }).code).toBe(EXIT_OK);
  });
});

describe('built CLI: usage errors (exit 2)', () => {
  it.each([
    [['--format', 'xml']],
    [['--min-human', '120']],
    [['--min-human', 'abc']],
    [['--max-bot-only', '-1']],
    [['--unknown']],
    [['positional']],
    [['--repo', 'acme/widgets']],
    [['--since', '2026-12-01']],
    [['--repo', 'acme/widgets; rm -rf /', '--since', '2026-12-01']],
    [['--repo', 'acme/widgets', '--since', '2026-02-30']],
    [['--repo', 'acme/widgets', '--since', '2026-12-01', '--limit', '1e3']],
    [['--bot-pattern', '(']],
  ])('rejects %j', (args) => {
    const r = cli(args, { input: '[]' });
    expect(r.code).toBe(EXIT_USAGE);
    expect(r.stderr).toMatch(/^review-ledger: /);
    expect(r.stdout).toBe('');
  });

  it('rejects invalid JSON on stdin', () => {
    const r = cli([], { input: '{oops' });
    expect(r.code).toBe(EXIT_USAGE);
    expect(r.stderr).toContain('not valid JSON');
  });

  it('rejects JSON that is not a gh PR list', () => {
    const r = cli([], { input: '{"number":1}' });
    expect(r.code).toBe(EXIT_USAGE);
    expect(r.stderr).toContain('not a gh PR list');
  });

  it('prints help and version', () => {
    expect(cli(['--help']).stdout).toContain('Usage:');
    expect(cli(['--version']).stdout.trim()).toBe(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version);
  });
});

describe('built CLI: --repo via fake gh on PATH', () => {
  it('shells out to gh with the expected argv and prints the ledger', () => {
    const r = cli(['--repo', 'acme/storefront', '--since', '2026-12-01', '--limit', '50', '--bots', 'acme-cloud'], {
      env: { FAKE_GH_FIXTURE: fixturePath('app-account-pitfall.json') },
    });
    expect(r.stderr).toBe('');
    expect(r.code).toBe(EXIT_OK);
    expect(r.stdout).toContain('review ledger: acme/storefront, merged since 2026-12-01');
    expect(r.stdout).toContain('merged PRs:                 8');
    expect(JSON.parse(readFileSync(ghLog, 'utf8'))).toEqual([
      'pr',
      'list',
      '--repo',
      'acme/storefront',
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

  it('exits 3 when gh fails', () => {
    const r = cli(['--repo', 'acme/storefront', '--since', '2026-12-01'], {
      env: { FAKE_GH_FIXTURE: fixturePath('empty.json'), FAKE_GH_FAIL: 'HTTP 403: API rate limit exceeded' },
    });
    expect(r.code).toBe(EXIT_RUNTIME);
    expect(r.stderr).toContain('API rate limit exceeded');
    expect(r.stdout).toBe('');
  });
});

describe('run() in-process with an injected runner', () => {
  function io(runner: CommandRunner, stdinIsTTY = false) {
    const out: string[] = [];
    const err: string[] = [];
    const value: CliIO = {
      readStdin: async () => '[]',
      stdinIsTTY,
      stdout: (t) => out.push(t),
      stderr: (t) => err.push(t),
      env: {},
      runner,
    };
    return { value, out, err };
  }

  it('uses the runner for --repo', async () => {
    const calls: string[][] = [];
    const t = io(async (file, args) => {
      calls.push([file, ...args]);
      return { stdout: readFixture('mixed.json') };
    });
    const code = await run(['--repo', 'acme/widgets', '--since', '2026-12-01', '--format', 'json'], t.value);
    expect(code).toBe(EXIT_OK);
    expect(calls[0]?.[0]).toBe('gh');
    expect(JSON.parse(t.out.join('')).merged).toBe(12);
  });

  it('refuses to wait on an interactive terminal', async () => {
    const t = io(async () => ({ stdout: '[]' }), true);
    expect(await run([], t.value)).toBe(EXIT_USAGE);
    expect(t.err.join('')).toContain('no input');
  });
});
