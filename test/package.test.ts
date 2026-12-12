import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as api from '../src/index.js';
import { ROOT } from './helpers.js';

describe('package', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

  it('VERSION matches package.json', () => {
    expect(api.VERSION).toBe(pkg.version);
  });

  it('declares both bins', () => {
    expect(pkg.bin).toEqual({ 'review-ledger': 'dist/cli.js', 'review-ledger-mcp': 'dist/mcp.js' });
  });

  it('exports the core API', () => {
    for (const name of ['classifyPr', 'hasHumanReview', 'buildLedger', 'checkPolicy', 'createBotMatcher', 'createServer']) {
      expect(typeof (api as Record<string, unknown>)[name]).toBe('function');
    }
  });
});
