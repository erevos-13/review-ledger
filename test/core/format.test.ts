import { describe, expect, it } from 'vitest';
import { formatJson, formatLedger, formatMarkdown, formatTable } from '../../src/core/format.js';
import { buildLedger } from '../../src/core/ledger.js';
import type { Violation } from '../../src/core/policy.js';
import { pr, review } from '../helpers.js';

const ledger = buildLedger([
  pr('alice', [review('bob', 'COMMENTED', '')], [], 1),
  pr('alice', [review('bob', 'APPROVED', '')], [], 2),
  pr('alice', [review('coderabbitai', 'COMMENTED', 'x')], [], 3),
]);

const violation: Violation = {
  rule: 'min-human',
  threshold: 90,
  actual: 66.67,
  message: 'any human review 66.7% is below the minimum of 90%',
};

describe('formatTable', () => {
  it('prints the same table as the original script', () => {
    expect(formatTable(ledger)).toBe(
      [
        'merged PRs:                 3',
        'any human review:           67%',
        'human wrote something:      33%',
        'silent human approval only: 33%',
        'AI/bot review only:         33%',
        'no review at all:           0%',
        '',
      ].join('\n'),
    );
  });

  it('adds a scope header and violations when given', () => {
    const out = formatTable(ledger, { repo: 'acme/widgets', since: '2026-12-01', violations: [violation] });
    expect(out.startsWith('review ledger: acme/widgets, merged since 2026-12-01\n\nmerged PRs:')).toBe(true);
    expect(out).toContain('policy violations:\n  - min-human: any human review 66.7% is below the minimum of 90%');
  });

  it('prints 0% (not NaN%) for an empty ledger', () => {
    const out = formatTable(buildLedger([]));
    expect(out).not.toContain('NaN');
    expect(out).toContain('any human review:           0%');
  });
});

describe('formatMarkdown', () => {
  it('renders a markdown table', () => {
    const out = formatMarkdown(ledger, { repo: 'acme/widgets', since: '2026-12-01' });
    expect(out).toContain('### Review ledger — acme/widgets, merged since 2026-12-01');
    expect(out).toContain('| Metric | PRs | Share |');
    expect(out).toContain('| any human review | 2 | 67% |');
    expect(out).toContain('| AI/bot review only | 1 | 33% |');
    expect(out).not.toContain('Policy violations');
  });

  it('lists violations', () => {
    expect(formatMarkdown(ledger, { violations: [violation] })).toContain(
      '- `min-human`: any human review 66.7% is below the minimum of 90%',
    );
  });
});

describe('formatJson / formatLedger', () => {
  it('emits the ledger plus violations', () => {
    const parsed = JSON.parse(formatJson(ledger, { repo: 'acme/widgets', violations: [violation] }));
    expect(parsed).toMatchObject({ repo: 'acme/widgets', merged: 3, human: 2, violations: [{ rule: 'min-human' }] });
    expect(parsed.since).toBeUndefined();
  });

  it('dispatches on format', () => {
    expect(formatLedger(ledger, 'table')).toBe(formatTable(ledger));
    expect(formatLedger(ledger, 'markdown')).toBe(formatMarkdown(ledger));
    expect(formatLedger(ledger, 'json')).toBe(formatJson(ledger));
  });
});
