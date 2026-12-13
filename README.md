# review-ledger

The other half of the throughput dashboard.

A throughput dashboard counts what got merged. It says nothing about who read it. `review-ledger` gives you the second number: of the PRs you merged, how many did a person actually review, and how many did a person actually write something on.

It runs on plain [`gh`](https://cli.github.com) output, ships as a CLI and as an MCP server, and has no service, database or token of its own.

## The problem: two numbers, not one

When someone asks "how much faster are we with AI?", answer with two numbers:

1. **What shipped**: merged PRs in the period.
2. **What a person read**: the share of those PRs with any human review, and the share where a human wrote something.

In the enterprise "2x mandate" study ([arXiv 2607.01904](https://arxiv.org/abs/2607.01904)), merged PRs per developer went from 21.2 to 44.3 a month. Over the same stretch, the share of PRs with any human review fell from 89% to 68%, and the share where a human wrote a comment fell from about 39% to about 21%. The merged-PR metric showed none of that.

This tool is the script from the post [You Hit 2x. Review Paid the Bill.](https://www.voutsaridiso.com/blog/cmxk4x0rc0001w0gbsuuzhbfn), ported to typed TypeScript with tests, a CI-friendly policy check and an MCP server.

## Install

Requires Node.js 20+ and an authenticated GitHub CLI (`gh auth login`) if you want it to fetch PRs for you.

From source:

```sh
git clone https://github.com/erevos-13/review-ledger.git
cd review-ledger
npm ci
npm run build
npm link            # puts review-ledger and review-ledger-mcp on your PATH
```

Or straight from GitHub (builds on install):

```sh
npm install -g github:erevos-13/review-ledger
```

## CLI usage

Pipe `gh` output in, exactly as in the post:

```sh
gh pr list --repo owner/name --state merged --search "merged:>=2026-12-01" --limit 500 \
  --json number,author,reviews,comments | review-ledger
```

Or let the CLI call `gh` for you:

```sh
review-ledger --repo vercel/next.js --since 2026-12-01 --limit 50
```

| Flag | Meaning |
| --- | --- |
| `--repo <owner/name>` | Fetch merged PRs with `gh` instead of reading stdin |
| `--since <YYYY-MM-DD>` | Merged on or after this date (required with `--repo`) |
| `--limit <n>` | Max PRs to fetch, default 500 |
| `--bots a,b,c` | Extra logins to treat as bots. Merged with the `BOTS` env var |
| `--bot-pattern <regex>` | Bot login regex, default `\[bot\]$\|-bot$` (case-insensitive) |
| `--format table\|json\|markdown` | Output format, default `table` |
| `--min-human <pct>` | Policy: fail if fewer than `pct`% of merged PRs had any human review |
| `--max-bot-only <pct>` | Policy: fail if more than `pct`% of merged PRs had bot review only |

Exit codes: `0` ok, `1` policy violated, `2` usage or input error, `3` `gh` failed (not installed, not authenticated, network, rate limit).

`gh` is run with `execFile` and an argument vector, never through a shell, and `--repo`, `--since` and `--limit` are validated before it runs.

### Use it as a CI gate

```yaml
- run: npm install -g github:erevos-13/review-ledger
- run: |
    review-ledger --repo "$GITHUB_REPOSITORY" --since "$(date -d '7 days ago' +%F)" \
      --bots my-deploy-app --min-human 80 --max-bot-only 15 --format markdown >> "$GITHUB_STEP_SUMMARY"
  env:
    GH_TOKEN: ${{ github.token }}
```

## Output example

A real run against `vercel/next.js` on 2026-12-12 (50 most recent PRs merged since 2026-12-01). First pass, with the default bot list:

```
$ review-ledger --repo vercel/next.js --since 2026-12-01 --limit 50
review ledger: vercel/next.js, merged since 2026-12-01

merged PRs:                 50
any human review:           100%
human wrote something:      100%
silent human approval only: 0%
AI/bot review only:         0%
no review at all:           0%
```

100% human-written review is the pitfall from the post: the `vercel` app account approves and comments on every PR, and gh reports it as a plain login, so it looks like a person. After adding the app accounts to the bot list:

```
$ review-ledger --repo vercel/next.js --since 2026-12-01 --limit 50 --bots vercel,vercel-fleet-prod
review ledger: vercel/next.js, merged since 2026-12-01

merged PRs:                 50
any human review:           54%
human wrote something:      18%
silent human approval only: 36%
AI/bot review only:         46%
no review at all:           0%
```

What the second run says: in this sample, nearly half of the merged PRs (46%) were seen only by automation, and a person wrote something on fewer than one in five (18%). It's 50 PRs from one repo over 12 days, and the classification is a lower-bound approximation (see [Caveats](#caveats)), so read it as a signal to check, not a verdict on the project. The point is the method: the first number looked perfect until the bot list was fixed.

With `--format markdown --min-human 80`:

```markdown
### Review ledger — vercel/next.js, merged since 2026-12-01

| Metric | PRs | Share |
| --- | ---: | ---: |
| merged PRs | 50 | 100% |
| any human review | 27 | 54% |
| human wrote something | 9 | 18% |
| silent human approval only | 18 | 36% |
| AI/bot review only | 23 | 46% |
| no review at all | 0 | 0% |

**Policy violations:**

- `min-human`: any human review 54% is below the minimum of 80%
```

## MCP server

`review-ledger-mcp` is a stdio MCP server with two tools:

- `review_ledger` `{ repo, since, limit?, bots?, minHuman?, maxBotOnly? }` runs `gh` and returns a markdown summary plus the ledger as JSON (also as `structuredContent`).
- `classify_prs` `{ prs, bots? }` takes `gh pr list --json number,author,reviews,comments` output and returns a per-PR classification plus the ledger. No network access, so it suits agents that already have the data.

The server only writes protocol messages to stdout. Logs go to stderr. It reads the `BOTS` env var, and `review_ledger` needs `gh` on the server's `PATH`, already authenticated.

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "review-ledger": {
      "command": "review-ledger-mcp",
      "env": {
        "BOTS": "my-deploy-app,my-preview-app",
        "PATH": "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
      }
    }
  }
}
```

GUI apps often get a minimal `PATH`, so set it to include wherever `gh` and `node` live. Without a global install, use `"command": "node"` and `"args": ["/absolute/path/to/review-ledger/dist/mcp.js"]`.

Claude Code:

```sh
claude mcp add review-ledger -e BOTS=my-deploy-app -- review-ledger-mcp
```

Hermes (`~/.hermes/config.yaml`, or a profile's `config.yaml`):

```yaml
mcp_servers:
  review-ledger:
    command: review-ledger-mcp
    env:
      BOTS: my-deploy-app,my-preview-app
    enabled: true
```

## How classification works

For each merged PR:

- The **author** is ignored as a reviewer. Reviewing or commenting on your own PR does not count. Logins are compared case-insensitively.
- A **bot** is a login in the bot list (`github-actions`, `dependabot`, `renovate`, `coderabbitai`, `copilot-pull-request-reviewer`, plus `--bots` and `BOTS`), a login matching `\[bot\]$|-bot$`, or an actor gh marks with `is_bot: true`. The `app/` prefix gh puts on GitHub App PR authors is stripped.
- A **human** is any other non-empty login. Deleted accounts (gh returns `author: null`, shown as "ghost" on github.com) count as neither.

Then each PR lands in exactly one bucket:

| Bucket | Rule |
| --- | --- |
| `substantive` (human wrote something) | A human left a thread comment with a non-empty body, or a human review that has a body or is not `APPROVED` (`COMMENTED` and `CHANGES_REQUESTED` usually carry inline comments) |
| `silentOnly` (silent human approval only) | A human reviewed, but only with empty-body approvals |
| `botOnly` (AI/bot review only) | No human review, at least one bot review |
| `none` (no review at all) | Nothing from humans or bot reviewers. Bot thread comments, such as CI reports, do not count as review |

"Any human review" is `substantive + silentOnly`. Percentages are of merged PRs, and they are all 0 when there are no PRs (never `NaN`). The policy check passes vacuously for 0 PRs.

The same logic is available as a library:

```ts
import { buildLedger, checkPolicy, classifyPr, parsePullRequests } from 'review-ledger';

const prs = parsePullRequests(JSON.parse(ghJson));
const ledger = buildLedger(prs, { bots: ['my-deploy-app'] });
const violations = checkPolicy(ledger, { minHuman: 80, maxBotOnly: 15 });
```

## Caveats

- **Fix the bot list first.** gh drops the `[bot]` suffix for GitHub Apps, so app accounts that approve or comment on every PR (deploy previews, linters, AI reviewers) look like people. If the first run says close to 100% human review, look at who is reviewing before you trust it. The `classify_prs` MCP tool lists the human and bot reviewers of every PR.
- **"Substantive" is approximate.** `gh pr list` does not return inline comment counts per review. A `COMMENTED` or `CHANGES_REQUESTED` review with an empty body counts as substantive because it usually carries inline comments, and an empty-body approval counts as silent even if the reviewer left inline comments elsewhere.
- **Automation posting through a human account counts as human.** If a script or agent uses a person's token, the tool cannot tell. Add those accounts to `--bots` if they are dedicated service accounts.
- **Any non-approve review counts as written**, including `DISMISSED`, matching the original script.
- **`--limit` caps what you see.** On busy repos, raise it or narrow `--since`, otherwise you are measuring the most recent N PRs, not the period.

## Development

```sh
npm ci
npm run typecheck
npm test          # builds dist/ first; CLI and MCP tests spawn the built bins
npm run build
```

Tests never hit the network: `gh` is replaced by an injected runner or by a fake `gh` script on `PATH`.

## Sources

- Orfeas Voutsaridis, [You Hit 2x. Review Paid the Bill.](https://www.voutsaridiso.com/blog/cmxk4x0rc0001w0gbsuuzhbfn) (2026)
- Hao He, Bogdan Vasilescu et al., [AI Writes Faster Than Humans Can Review: A Longitudinal Study of an Enterprise "2x" Mandate](https://arxiv.org/abs/2607.01904), arXiv 2607.01904

## License

[MIT](LICENSE) © 2026 Orfeas Voutsaridis
