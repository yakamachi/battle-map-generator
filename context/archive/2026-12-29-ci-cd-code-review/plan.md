# AI Code Review on Every Pull Request Implementation Plan

## Overview

Run `reviewer/review.sh` in GitHub Actions on every pull request to `main`. Each run updates one comment, sets a passed or failed label and shows a green or red check. Adding the label `ai-cr:review` runs it again. The same change adds the reviewer's own tests and a dependency check to CI.

## Current State Analysis

- `reviewer/review.sh` is on `main` (070d208) and done. It prints JSON on exit code 0 and nothing otherwise: 2 setup, 3 nothing to review, 4 diff too large, 5 no review.
- Nothing in CI runs the reviewer or its 102 tests. `AGENTS.md:32` says so.
- `ci.yml` has six jobs, all required by branch protection (strict, admins included). There are no path filters, on purpose.
- The repository secret `CLAUDE_CODE_OAUTH_TOKEN` exists and works with `--restricted` on `ubuntu-latest` (see `change.md`).
- Lock files are in `reviewer/exclude.txt`, so no automated review sees dependency changes.
- GitHub's dependency comparison API answers 403 for this repository. The dependency graph is probably off; the owner has to check the setting.

## Desired End State

| Outcome of `review.sh` | Check | Label | Comment |
| --- | --- | --- | --- |
| Exit 0, verdict `pass` | green | `ai-cr:passed` | verdict, scores, summary |
| Exit 0, verdict `fail` | red | `ai-cr:failed` | verdict, scores, summary |
| Exit 3 | green | none | "Nothing to review" |
| Any other code, or no code at all | red | none | "No review", the reason, how to rerun |

- A pull request has one review comment, updated in place, which names the reviewed commit.
- A review runs when a pull request opens or reopens and after every push. A new push cancels the review still running.
- Adding an unrelated label neither cancels a review nor changes its result.
- The check is not required at first. The owner makes it required after a few real pull requests.

### Key Discoveries:

- GitHub counts a job skipped by `if` as success, and branch protection reads only the newest check suite of a workflow. If the review workflow listened to `labeled`, any label could turn a failed review green. With `cancel-in-progress` it would also cancel a running one. The rerun label therefore gets its own workflow.
- With `pull_request`, GitHub runs the workflow file from the pull request's merge commit, and `uses: ./path` is read from the workspace. Checking out `main` at the workspace root makes the action, script, prompt and rules come from `main`.
- `pull_request_target` has been blocked by default in public repositories since 2026-12-02, and is not needed here.
- Labels and comments made with `GITHUB_TOKEN` do not start workflows, so there is no loop.
- `gh pr comment --edit-last` edits the last comment of `github-actions[bot]`, which every workflow shares. A hidden marker plus an author check is safer.
- `reviewer/review.test.mjs:115-147` shows the stub pattern to follow. Its helpers are local, and its stub records only the last call.
- `deploy.yml:145-153` is the precedent for a commented `if: always()` step.

## What We're NOT Doing

- Making `ai-review` a required check. This is an owner action after the trial, noted in `infrastructure.md`.
- Changing `review.sh`, `prompt.md`, `schema.json` or `exclude.txt`.
- Reviewing pull requests from forks. They get a red check that says so.
- Supporting Dependabot pull requests. Dependabot is off here, and it would need its own copy of the secret.
- A label for "nothing to review" or "no review".
- Skipping draft pull requests.
- Auto-approving, auto-merging, inline comments on lines, or promptfoo.
- Updating the `@v4` actions in the existing CI jobs.
- Running `reviewer/check.sh` in CI. It uses the plan limit and is only needed after a prompt or schema change.

## Implementation Approach

The logic that can go wrong lives in a tested Bash script, `reviewer/publish.sh`, and the workflow files only connect steps. The composite action installs Claude Code and runs `review.sh`; it reports what happened and never decides the check's colour. `publish.sh` is the only place that maps an outcome to a comment, a label and an exit code, and that exit code is the gate.

The work needs two pull requests, because the workflow loads the action from `main`: the action has to be merged first.

## Critical Implementation Details

- **State sequencing**: check out `main` at the workspace root first and the pull request into `pr/` second, because a root checkout cleans the workspace. Both use `persist-credentials: false`, so no GitHub token is left in files the model can read. Nothing under `pr/` is ever executed.
- **State sequencing**: remove the old result labels before the review starts. Otherwise a new push keeps `ai-cr:passed` from the previous commit while the review runs, or for good if the job dies.
- **Debug & observability**: `summary` is model-written text based on untrusted input. It goes to files only, never to the job log, where a line starting with `::` would run as a workflow command.

## Phase 1: Building blocks

### Overview

Everything the workflow needs, tested and merged to `main`. Nothing reviews pull requests yet.

### Changes Required:

#### 1. Publishing script

**File**: `reviewer/publish.sh`

**Intent**: Turn the outcome of `review.sh` into the comment, the label and the check result described in Desired End State. Keep it in Bash with `gh` and `jq`, like `review.sh`.

**Contract**:

- `publish.sh start` removes `ai-cr:passed` and `ai-cr:failed` if present.
- `publish.sh result <exit-code> <review-file> <log-file>` publishes. An empty exit code means the review step never finished and counts as "no review".
- Environment: `GH_TOKEN`, `GH_REPO`, `PR_NUMBER`, `HEAD_SHA`, `RUN_URL`; optional `GITHUB_STEP_SUMMARY`, which gets the same text.
- Exit codes: 0 green, 1 red, 2 wrong usage, setup or a failed GitHub call. A failed GitHub call is never green.
- Exit code 0 with a file that is not a valid review counts as "no review".
- The comment starts with the marker `<!-- ai-review -->`. An existing comment is updated only if it starts with the marker and its author is `github-actions[bot]`.
- Order in the comment: result, scores, commit, run link, then the summary, so an unclosed code block in the summary cannot hide the rest.
- `@` in model and log text gets a zero-width space after it, so a review never notifies anyone. The body is cut at 60,000 bytes on a character boundary, with a note. GitHub's limit is 65,536.
- Labels are read first and removed only if present.

#### 2. Tests for the publishing script

**File**: `reviewer/publish.test.mjs`

**Intent**: Cover every row of the outcome table and the untrusted-text rules without calling GitHub, following `review.test.mjs`.

**Contract**: `node:test` with a stub `gh` on `PATH` that logs every call in order and answers by subcommand. Copy the few small helpers it needs instead of refactoring `review.test.mjs`. Cases:

- each outcome row: exit code, labels added and removed, comment text
- exit codes 2, 4, 5, 124, 143, an empty code and an unknown code are all red with no label
- exit code 0 with a missing, broken or incomplete review file
- create versus update; a marker in someone else's comment is not picked up
- `start` with no, one or both labels
- a summary with `::error::`, `$(...)`, `@name`, an unclosed code block and more than 60,000 bytes, including multi-byte characters at the cut
- nothing from the summary on stdout or stderr
- a failing `gh` call exits 2; a missing tool or variable exits 2

#### 3. Review action

**File**: `.github/actions/ai-reviewer/action.yml`

**Intent**: A composite action that installs a pinned Claude Code and runs `review.sh`, so the workflow stays easy to read.

**Contract**:

- Inputs: `oauth-token`, `review-root`, `head-sha` (added in the Phase 1 review: the action stops unless `review-root` is at that commit), `base`, `pr-title`, `pr-body`, `model` (default `sonnet`), `claude-version` (default `2.1.358`).
- Outputs: `exit-code`, `review-file`, `log-file`. The files are in `RUNNER_TEMP`.
- The action succeeds whatever `review.sh` returns, and fails only if it could not run it at all.
- `review.sh` writes to files and is never piped. Its exit code is captured directly.
- The token is in the environment of the review step only, not of the `npm install` step. All inputs reach the scripts through `env`.
- The install has a time limit through `timeout`.
- The job log shows the exit code, the verdict and the six scores. The log file is printed between `::stop-commands::` markers with a random token.

#### 4. CI jobs

**File**: `.github/workflows/ci.yml`

**Intent**: Run the reviewer's tests on every pull request, and check dependency changes that the AI reviewer skips.

**Contract**:

- Job `reviewer`: `bash -n` on the scripts, then `node --test` on both test files. Node 24, `timeout-minutes: 10`.
- Job `dependencies`: `actions/dependency-review-action@v5` with `fail-on-severity: high`, only on `pull_request`, because a manual run has nothing to compare. `timeout-minutes: 5`.
- Neither job gets extra permissions. Update the header comment, which says that all jobs are required.

#### 5. Documentation

**Files**: `AGENTS.md`, `reviewer/README.md`, `context/foundation/infrastructure.md`, `context/foundation/test-plan.md`

**Intent**: Say that CI runs the reviewer's tests and the dependency check, and correct the outdated claim about secrets.

**Contract**: the `reviewer/` line in `AGENTS.md` Testing; the README's Tests section and a short `publish.sh` section; two rows in the test plan's gates table; `infrastructure.md` Operational Story, where "no long-lived secret in GitHub" becomes "no long-lived Azure secret", naming the ones that exist.

### Success Criteria:

#### Automated Verification:

- Scripts parse: `bash -n reviewer/review.sh reviewer/publish.sh reviewer/check.sh`, one file at a time
- Reviewer tests pass: `node --test reviewer/review.test.mjs reviewer/publish.test.mjs`
- Deliberate breaks turn tests red: mapping exit code 5 to green, dropping the author check, dropping the `@` rule
- `ci.yml` and `action.yml` parse as YAML
- On the pull request, all CI jobs are green, including `reviewer` and `dependencies`

#### Manual Verification:

- The owner turned on the dependency graph in the repository settings, or confirmed that it was on
- The comment text for pass, fail, nothing to review and no review reads well, checked from sample output
- The first pull request is merged, and the Azure deploy succeeded
- `reviewer` and `dependencies` are added to the required checks, with the owner's approval of the exact command

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human before proceeding. The phase review (`/10x-impl-review ci-cd-code-review phase 1`) runs before the pull request is merged.

---

## Phase 2: Workflows

### Overview

Switch the review on. This phase starts from a fresh branch off `main` after the first pull request is merged, and its own pull request is the first one reviewed.

### Changes Required:

#### 1. Review workflow

**File**: `.github/workflows/ai-review.yml`

**Intent**: Review the pull request on opening, reopening and every push, and show the result as the check `ai-review`.

**Contract**:

- `pull_request` to `main` with types `opened`, `synchronize`, `reopened`. Never `labeled`; a comment says why.
- Permissions: `contents: read`, `pull-requests: write`.
- Concurrency group per pull request with `cancel-in-progress: true`.
- One job, `ai-review`, with no job-level `if`, because a skipped job counts as green. `timeout-minutes: 15`.
- Steps in order:
  1. Fail with a clear message if the pull request comes from a fork.
  2. Check out `main` at the root.
  3. Check out `head.sha` with full history into `pr/`.
  4. `publish.sh start`.
  5. The review action with `base: origin/main` and `head-sha` set to `head.sha`.
  6. `publish.sh result`, which runs unless the job was cancelled or `main` could not be checked out. Its exit code decides the check.
- The secret is passed only to the review action. `actions/checkout` is pinned to v7.0.1 (`3d3c42e5aac5ba805825da76410c181273ba90b1`), because this workflow handles a secret.

#### 2. Rerun workflow

**File**: `.github/workflows/ai-review-rerun.yml`

**Intent**: When `ai-cr:review` is added, restart the review run of the current commit. Restarting the original run keeps one check with one name.

**Contract**:

- `pull_request` to `main`, type `labeled`. One job, `ai-review-rerun`, only for this label and only for branches of this repository. This job is never a required check, so skipping it is harmless.
- Permissions: `actions: write`, `pull-requests: write`. No checkout and no secret.
- Remove the label first, so that it can be added again. Then find the newest `ai-review.yml` run for `head.sha`:
  - finished: rerun it
  - queued or running: say so and succeed
  - none: fail and ask for a new push
- A rerun uses the title and description from the original event. Say so in the README.

If `GITHUB_TOKEN` cannot rerun a run, stop and ask. Do not add `labeled` to the review workflow.

#### 3. Labels

**Where**: repository settings, through `gh label create`

**Intent**: Create `ai-cr:passed` (green, `0E8A16`), `ai-cr:failed` (red, `B60205`) and `ai-cr:review` once, with descriptions, so that workflows do not have to manage them.

**Contract**: the exact three names. This is done with the owner's approval when the phase starts.

#### 4. Documentation

**Files**: `AGENTS.md`, `reviewer/README.md`, `context/foundation/infrastructure.md`, `context/foundation/test-plan.md`, `context/foundation/roadmap.md`

**Intent**: Describe what a pull request shows, how to rerun, and why the check is not required yet.

**Contract**:

- `AGENTS.md`: the check, the labels, "never add `labeled` to `ai-review.yml`", and that it is not required yet.
- README: an "In pull requests" section with the outcome table and the rerun label.
- `infrastructure.md`: the CI/CD paragraph, how the owner makes the check required, and two risk rows: an outage or a used-up Pro limit, and a person with push access editing the workflow to read the secret.
- `test-plan.md`: one gates row, marked as not required.
- `roadmap.md:189` (Polish): the reviewer now runs in CI.

### Success Criteria:

#### Automated Verification:

- Both workflow files parse as YAML
- Reviewer tests still pass: `node --test reviewer/review.test.mjs reviewer/publish.test.mjs`
- On its own pull request, `ai-review` finishes with a verdict, one comment and the matching label
- Adding `ai-cr:review` restarts the review, the label disappears, and there is still only one review comment
- The job log contains neither the token nor text from the summary

#### Manual Verification:

- The review comment on the pull request is readable and its findings make sense
- The second pull request is merged, and the Azure deploy succeeded

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human before proceeding. The phase review runs before the pull request is merged, so that its fixes are reviewed too.

---

## Phase 3: Live proof and closeout

### Overview

Prove the behaviour that tests cannot: a red check stays red, a fixed change turns green, and a docs-only pull request passes without claiming a review. Then collect the evidence and close both changes.

### Changes Required:

#### 1. Trial pull request

**Where**: a temporary branch from `main` with `reviewer/samples/flawed.diff` applied. It is never merged.

**Intent**: Show a failed review on a real pull request, try to bypass it, then fix it.

**Contract**: The title says that it is a trial and must not be merged. In order:

1. Wait for the red `ai-review` check and the `ai-cr:failed` label.
2. Add an unrelated existing label, `question`. No new `ai-review` run may appear, and the check must stay red.
3. Pause for the owner's screenshots.
4. Replace the flawed change with `reviewer/samples/clean.diff` and push. The check turns green, the label changes, and the same comment is updated.
5. Close the pull request and delete the branch.

If step 2 turns the check green, stop: the check must not become required until that is fixed.

#### 2. Closeout pull request

**Files**: `context/changes/ai-code-reviewer/`, `context/changes/ci-cd-code-review/`

**Intent**: Archive both changes in one docs-only pull request, which also tests the "nothing to review" case.

**Contract**: Use `/10x-archive` for each. Progress SHAs point to the squash commits on `main`; for `ai-code-reviewer` that is `070d208`. The pull request changes only `.md` files under `context/changes/` and `context/archive/`. First push the `ai-code-reviewer` archive and check the result, then record it here and push the archive of this change to the same pull request.

### Success Criteria:

#### Automated Verification:

- The trial pull request shows a red `ai-review` and `ai-cr:failed` for the flawed sample
- After an unrelated label, `gh pr checks` still shows `ai-review` as failed, and no new run was created
- After the fix, the check is green, the label is `ai-cr:passed`, and there is still one review comment
- The trial pull request is closed without merging, and its branch is deleted
- The docs-only closeout pull request shows a green `ai-review`, "Nothing to review" and no result label

#### Manual Verification:

- The owner has the three Champion screenshots: the pipeline view with its job, the job log, and the review comment
- The review comments on the trial pull request name the planted problems correctly

**Implementation Note**: This phase changes no product code. Opening, labelling and closing pull requests needs the owner's approval at the start of the phase; merging stays with the owner.

---

## Testing Strategy

### Unit Tests:

- `reviewer/publish.test.mjs`: every outcome, comment create and update, labels, untrusted text, failing GitHub calls.
- `reviewer/review.test.mjs`: unchanged, now also run in CI.

### Integration Tests:

- The live runs in Phases 2 and 3. A workflow can only be tested properly on GitHub.

### Manual Testing Steps:

1. Read the review comment on the second pull request as if you were its author.
2. On the trial pull request, compare the comment with the four planted problems.
3. Check that the job log is good enough for the screenshot and shows no secret.

## Performance Considerations

- The token test ran two reviews in 35 s, and the whole job, including the tests, took about a minute. The review workflow runs next to CI, so it should not delay a merge.
- Every push uses the Pro limit that is shared with interactive work. A new push cancels the review still running.

## Migration Notes

- Merging each of the three pull requests deploys to Azure. None of them changes the app.
- To switch the review off, disable the `AI review` workflow in the Actions tab. If the check is required by then, remove it from branch protection first.
- Pull requests opened before Phase 2, such as #29, get a review only after their next push.

## References

- Change notes: `context/changes/ci-cd-code-review/change.md`
- Open points from the reviewer change: `context/changes/ai-code-reviewer/follow-ups/review-fixes.md`
- Test pattern: `reviewer/review.test.mjs:83-147`
- Untrusted text handling: `reviewer/review.sh:112-118`, `reviewer/review.sh:165-167`
- Commented `always()` step: `.github/workflows/deploy.yml:145-153`
- GitHub docs: [skipped jobs and checks](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks), [concurrency](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#concurrency), [`GITHUB_TOKEN` events](https://docs.github.com/en/actions/concepts/security/github_token), [rerunning workflows](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Building blocks

#### Automated

- [x] 1.1 Scripts parse with `bash -n` — 0a47dfe
- [x] 1.2 Reviewer tests pass — 0a47dfe
- [x] 1.3 Deliberate breaks turn tests red — 0a47dfe
- [x] 1.4 `ci.yml` and `action.yml` parse as YAML — 0a47dfe
- [x] 1.5 All CI jobs are green on the pull request, including `reviewer` and `dependencies` — 0a47dfe

#### Manual

- [x] 1.6 Dependency graph is on in the repository settings — 0a47dfe
- [x] 1.7 Comment text for all four outcomes reads well — 0a47dfe
- [x] 1.8 First pull request merged and Azure deploy succeeded — 0a47dfe
- [x] 1.9 `reviewer` and `dependencies` added to the required checks — 0a47dfe

### Phase 2: Workflows

#### Automated

- [x] 2.1 Both workflow files parse as YAML — b94e6e2
- [x] 2.2 Reviewer tests still pass — b94e6e2
- [x] 2.3 `ai-review` finishes on its own pull request with a verdict, one comment and the matching label — b94e6e2
- [x] 2.4 Adding `ai-cr:review` restarts the review and leaves one comment — b94e6e2
- [x] 2.5 Job log contains neither the token nor summary text — b94e6e2

#### Manual

- [x] 2.6 Review comment is readable and its findings make sense — b94e6e2
- [x] 2.7 Second pull request merged and Azure deploy succeeded — b94e6e2

### Phase 3: Live proof and closeout

#### Automated

- [x] 3.1 Flawed sample gives a red `ai-review` and `ai-cr:failed` — b94e6e2
- [x] 3.2 An unrelated label leaves the check red and starts no new run — b94e6e2
- [x] 3.3 The fixed change turns the check green, switches the label and keeps one comment — b94e6e2
- [x] 3.4 Trial pull request closed without merging and its branch deleted — b94e6e2
- [x] 3.5 Docs-only closeout pull request shows green, "Nothing to review" and no result label — b94e6e2

#### Manual

- [x] 3.6 Three Champion screenshots taken — b94e6e2
- [x] 3.7 Trial review names the planted problems correctly — b94e6e2
