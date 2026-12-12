import type { Ledger } from './ledger.js';
import type { Violation } from './policy.js';

export type OutputFormat = 'table' | 'json' | 'markdown';
export const OUTPUT_FORMATS: readonly OutputFormat[] = ['table', 'json', 'markdown'];

export interface ReportContext {
  repo?: string;
  since?: string;
  violations?: readonly Violation[];
}

/** Whole-number percentage of merged PRs, the way the original script prints it. */
function pct(n: number, merged: number): string {
  return `${((100 * n) / (merged || 1)).toFixed(0)}%`;
}

const ROWS = [
  ['any human review', 'human'],
  ['human wrote something', 'substantive'],
  ['silent human approval only', 'silentOnly'],
  ['AI/bot review only', 'botOnly'],
  ['no review at all', 'none'],
] as const;

function scope(ctx: ReportContext): string | undefined {
  if (!ctx.repo && !ctx.since) return undefined;
  return [ctx.repo, ctx.since ? `merged since ${ctx.since}` : undefined].filter(Boolean).join(', ');
}

export function formatTable(ledger: Ledger, ctx: ReportContext = {}): string {
  const lines: string[] = [];
  const s = scope(ctx);
  if (s) lines.push(`review ledger: ${s}`, '');
  const width = 'silent human approval only: '.length;
  lines.push(`${'merged PRs:'.padEnd(width)}${ledger.merged}`);
  for (const [label, key] of ROWS) {
    lines.push(`${`${label}:`.padEnd(width)}${pct(ledger[key], ledger.merged)}`);
  }
  lines.push(...violationLines(ctx.violations));
  return `${lines.join('\n')}\n`;
}

export function formatMarkdown(ledger: Ledger, ctx: ReportContext = {}): string {
  const lines: string[] = [];
  const s = scope(ctx);
  lines.push(`### Review ledger${s ? ` — ${s}` : ''}`, '');
  lines.push('| Metric | PRs | Share |', '| --- | ---: | ---: |');
  lines.push(`| merged PRs | ${ledger.merged} | 100% |`);
  for (const [label, key] of ROWS) {
    lines.push(`| ${label} | ${ledger[key]} | ${pct(ledger[key], ledger.merged)} |`);
  }
  if (ctx.violations?.length) {
    lines.push('', '**Policy violations:**', '');
    for (const v of ctx.violations) lines.push(`- \`${v.rule}\`: ${v.message}`);
  }
  return `${lines.join('\n')}\n`;
}

export function formatJson(ledger: Ledger, ctx: ReportContext = {}): string {
  const out = {
    ...(ctx.repo ? { repo: ctx.repo } : {}),
    ...(ctx.since ? { since: ctx.since } : {}),
    ...ledger,
    violations: ctx.violations ?? [],
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}

export function formatLedger(ledger: Ledger, format: OutputFormat, ctx: ReportContext = {}): string {
  switch (format) {
    case 'json':
      return formatJson(ledger, ctx);
    case 'markdown':
      return formatMarkdown(ledger, ctx);
    case 'table':
      return formatTable(ledger, ctx);
  }
}

function violationLines(violations: readonly Violation[] | undefined): string[] {
  if (!violations?.length) return [];
  return ['', 'policy violations:', ...violations.map((v) => `  - ${v.rule}: ${v.message}`)];
}
