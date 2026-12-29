# AI code reviewer

Reviews a git diff with Claude and prints the result as JSON: six scores from 1 to 10, a `pass` or `fail` verdict and a Markdown summary. It knows this project's written rules and can read the repository, but it cannot change files, run commands or use the internet.

## Requirements

- [Claude Code](https://code.claude.com/docs) 2.1.248 or later, logged in with a Claude plan. Tested on 2.1.358.
- `git`, `jq` and GNU `timeout` (part of coreutils).

Reviews count against the plan's normal usage limit. API keys and other provider settings are removed from the run, so it is never billed per token. If usage credits are switched on in the Claude settings, a run over the plan limit can still use them.

## Usage

```bash
reviewer/review.sh --base origin/main | jq -r .summary   # review the current branch
reviewer/review.sh --diff change.diff                    # review a diff file ("-" reads stdin)
```

Only committed changes are reviewed. With `--base`, the files listed in `exclude.txt` are left out and the reviewer only gets their names. A diff file is reviewed as it is, and its changes must already be in the files on disk.

| Exit code | Meaning |
| --- | --- |
| 0 | Reviewed. The verdict in the JSON can still be `fail`. |
| 2 | Wrong usage, or something is missing |
| 3 | Nothing to review, for example only skipped files changed |
| 4 | The diff is over the size limit |
| 5 | No review: Claude failed, ran out of time or turns, gave an invalid answer, or the diff hides code as binary |

Only exit code 0 is a review. Never treat another code as a pass.

| Setting (environment) | Default | Meaning |
| --- | --- | --- |
| `REVIEW_ROOT` | this repo | The checkout to review. The script, prompt and rules always come from the reviewer's own checkout. |
| `REVIEW_MODEL` | `sonnet` | Claude model |
| `REVIEW_MAX_DIFF_BYTES` | `150000` | Size limit for the diff |
| `REVIEW_MAX_TURNS` | `20` | How many steps Claude may take |
| `REVIEW_TIMEOUT` | `300` | Time limit in seconds |
| `PR_TITLE`, `PR_BODY` | empty | Description of the change |

## When a change fails

Only for a bug, a security problem or a broken written rule. Style, documentation and small test gaps lower the scores but never fail a change. The full instructions are in `prompt.md`, and the output format is in `schema.json`.

## What is sent to Anthropic

The diff, the names of skipped files, the title and description, the matching rule files (`AGENTS.md` files and `context/foundation/lessons.md`) and any repository file Claude opens. That can include untracked files in the checkout, such as a local `.env`.

## Tests

```bash
node --test reviewer/review.test.mjs   # the script, with a fake claude: free
reviewer/check.sh                      # the real model on both samples: two runs on the plan
```

`check.sh` expects `samples/flawed.diff` to fail with all four planted problems named, and `samples/clean.diff` to pass. Run it after every change to `prompt.md` or `schema.json`.
