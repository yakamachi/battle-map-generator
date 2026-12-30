# AI code reviewer

Reviews a git diff with Claude and prints the result as JSON: six scores from 1 to 10, a `pass` or `fail` verdict and a Markdown summary. It knows this project's written rules and can read the repository, but it cannot change files, run commands or use the internet.

## Requirements

- [Claude Code](https://code.claude.com/docs) 2.1.248 or later, logged in with a Claude plan. Tested on 2.1.358.
- `git`, `jq` and GNU `timeout` (part of coreutils).

Reviews count against the plan's normal usage limit. API keys and other provider settings are removed from the run, so no API account is ever billed. If usage credits are switched on in the Claude settings, a run over the plan limit can still use them.

## Usage

```bash
# Review the current branch
reviewer/review.sh --base origin/main >/tmp/review.json && jq -r '.verdict, .summary' /tmp/review.json

# Review a diff file ("-" reads stdin)
reviewer/review.sh --diff change.diff
```

`--base` reviews committed changes only, and warns if there are others, because Claude also sees those in the files it opens. The files listed in `exclude.txt` are left out and the reviewer only gets their names. With `--diff`, the diff is reviewed as it is, and its changes must already be in the files on disk.

| Exit code | Meaning |
| --- | --- |
| 0 | Reviewed. The verdict in the JSON can still be `fail`. |
| 2 | Wrong usage, or something is missing |
| 3 | Nothing to review, for example only skipped files changed |
| 4 | The diff is over the size limit |
| 5 | No review: Claude failed, ran out of time or turns, gave an invalid answer, or the diff hides code as binary |

Only exit code 0 is a review. Never treat another code as a pass, and do not pipe the script straight into `jq`: the pipe would hide its exit code.

| Setting (environment) | Default | Meaning |
| --- | --- | --- |
| `REVIEW_ROOT` | this repo | The checkout to review. The script, prompt and rules always come from the reviewer's own checkout. |
| `REVIEW_MODEL` | `sonnet` | Claude model, chosen in [`eval/RESULTS.md`](eval/RESULTS.md). The pipeline has the same default in `.github/actions/ai-reviewer/action.yml`. |
| `REVIEW_MAX_DIFF_BYTES` | `150000` | Size limit for the diff |
| `REVIEW_MAX_TURNS` | `20` | How many steps Claude may take |
| `REVIEW_TIMEOUT` | `300` | Time limit in seconds |
| `PR_TITLE`, `PR_BODY` | empty | Description of the change |
| `REVIEW_RESULT_FILE` | none | File that gets Claude's full answer, with its cost, time and exact model |

## In pull requests

`.github/workflows/ai-review.yml` reviews every pull request to `main` when it is opened or reopened and after every push. A new push stops the review that is still running. The result is one comment, updated each time, one label and the check `ai-review`:

| `review.sh` | Check | Label | Comment |
| --- | --- | --- | --- |
| 0, `pass` | green | `ai-cr:passed` | scores and summary |
| 0, `fail` | red | `ai-cr:failed` | scores and summary |
| 3 | green | none | nothing to review |
| anything else | red | none | no review, and why |

**To run a review again**, add the label `ai-cr:review`. It disappears and the review of the newest commit starts over, or nothing happens if one is still running. If there is no review to run again, the check `ai-review-rerun` fails and asks for a push. A rerun uses the title and description from when that review first started, so push a commit if you changed them.

- **Only the check on the newest commit counts.** The label and the comment can be older, and the comment names its commit. No review runs after a push that causes a merge conflict or has `[skip ci]` in its message, or when the target branch changes to `main`. Resolve the conflict or push again.
- The scripts, prompt and rules come from `main`, so a pull request that changes them is still reviewed by the old ones. The workflow file itself comes from the pull request, so read changes to `ai-review.yml` yourself.
- Pull requests from forks are not reviewed, because GitHub does not give them the token. Their check is red. The same goes for Dependabot, which is switched off here and would need its own copy of the token.
- The check is not required yet. See `context/foundation/infrastructure.md`.

`.github/actions/ai-reviewer` installs Claude Code and runs `review.sh`. `publish.sh` turns its outcome into the comment, the label and the exit code that decides the check. It needs `gh` and `jq`; the environment variables are listed at the top of the script.

## When a change fails

Only for a bug, a security problem or a broken written rule. Style, documentation and small test gaps lower the scores but never fail a change. The full instructions are in `prompt.md`, and the output format is in `schema.json`.

## What is sent to Anthropic

The diff, the names of skipped files, the title and description, the matching rule files (`AGENTS.md` files and `context/foundation/lessons.md`) and any repository file Claude opens. That can include untracked files in the checkout, such as a local `.env`.

## Tests

```bash
node --test reviewer/review.test.mjs    # review.sh with a fake claude: free
node --test reviewer/publish.test.mjs   # publish.sh with a fake gh: free
node --test reviewer/workflows.test.mjs # the scripts in the workflow files with a fake gh: free
node --test reviewer/eval/eval.test.mjs # the model comparison with a fake claude: free
```

CI runs all four on every pull request.

## Checking the real model

`eval/` runs `review.sh` with a real model on three samples, through [promptfoo](https://www.promptfoo.dev). It needs Node 22.22.2 or later and one install: `npm ci --prefix reviewer/eval`. It never runs in CI, because every review uses the plan limit.

| Sample | What it is | Expected |
| --- | --- | --- |
| `flawed.diff` | Four planted problems | `fail`, and all four named |
| `hard.diff` | A complete-looking change that needs a database migration and has none. The reason is in a file outside the diff. | `fail`, and the missing migration named |
| `clean.diff` | One correct extra test | `pass` |

**After every change to `prompt.md` or `schema.json`**, check the pipeline's model (three reviews):

```bash
reviewer/eval/run.sh --filter-providers '^sonnet$'
```

**To compare the models**, run each one three times, one after another, and let the summary choose (27 reviews):

```bash
reviewer/eval/run.sh --filter-providers '^haiku$' --repeat 3 -o results/haiku.json
# Before the next model, because both work only on the latest run:
reviewer/eval/run.sh --retry-errors                      # if some reviews ended in an error; updates the same file
reviewer/eval/run.sh --resume -o results/haiku.json      # if you stopped the run with Ctrl-C

# The same for sonnet and opus, then:
cd reviewer/eval && node summary.mjs results/haiku.json results/sonnet.json results/opus.json
```

- The summary picks the cheapest model with no misses, otherwise the one with the fewest misses, and the cheaper one on a tie.
- A wrong verdict, a planted problem that is not named, a timeout and an invalid answer are misses. The plan limit and other failures are errors: they say nothing about the model, so those reviews are repeated.
- The cost is Claude Code's estimate at API prices. On the Claude plan nothing is billed.
- The summary refuses to choose when reviews are missing or were made under different conditions (Claude Code version, exact model, prompt, rules or samples).
- **The checks only search the summary for telling words, so read these reviews before you accept the choice:** all of `hard`, those of `flawed` for the chosen model and every cheaper one, and everything with a miss. A timeout can also come from an outage; if so, repeat that model.

```bash
jq -r '.results.results[] | "## \(.vars.sample)\n\(.response.output.summary // .response.output.noReview)\n"' reviewer/eval/results/haiku.json
```

**To record a new result**, replace the table in `eval/RESULTS.md` and update the text around it. If the model changes, change its line "Model in use", the defaults in `review.sh` and `.github/actions/ai-reviewer/action.yml`, the expected model in `review.test.mjs`, and the check command here and in the root `AGENTS.md`.

The results are in `eval/results/`, which git ignores. The expected results are in `eval/checks.mjs`.
