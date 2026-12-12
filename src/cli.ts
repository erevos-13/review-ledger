#!/usr/bin/env node
import { run } from './cli-main.js';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

run(process.argv.slice(2), {
  readStdin,
  stdinIsTTY: Boolean(process.stdin.isTTY),
  stdout: (t) => process.stdout.write(t),
  stderr: (t) => process.stderr.write(t),
  env: process.env,
}).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    process.stderr.write(`review-ledger: unexpected error: ${(err as Error)?.stack ?? String(err)}\n`);
    process.exitCode = 3;
  },
);
