# Reviewer Model Comparison Implementation Plan

## Overview

Compare Haiku, Sonnet and Opus as the AI code reviewer. promptfoo runs our own `reviewer/review.sh` with each model on three fixed samples, three times each, and the results decide which model the pipeline uses. The same set then replaces `reviewer/check.sh` as the check to run after a prompt change.

## Current State Analysis

- `reviewer/review.sh:23` takes the model from `REVIEW_MODEL` and defaults to `sonnet`. The pipeline has its own default in `.github/actions/ai-reviewer/action.yml:30-33`. Nobody has compared the models; Sonnet was a choice without evidence.
- `review.sh` validates Claude's answer and prints only the review (`reviewer/review.sh:170-182`). The cost estimate, duration, token usage and exact model name are in the answer but are dropped.
- `reviewer/check.sh` runs the current model on `samples/flawed.diff` (four planted problems, must fail) and `samples/clean.diff` (must pass), each applied in a temporary worktree at commit `1e6340fd2e52527e9b84b3a6b077e214d9e38c22`. Its own tests are in `reviewer/review.test.mjs:501-575`.
- Sonnet already finds all four planted problems, so these two samples alone may not show a difference between the models.
- The Claude Pro plan allows all three models through `claude -p --restricted` (checked 2026-12-30: Haiku 5.5, Sonnet 5.6, Opus 5.6).

## Desired End State

- `reviewer/eval/` holds the promptfoo set. One command runs it, on the plan login, with telemetry, update checks and sharing off.
- `reviewer/eval/RESULTS.md` shows, per model: correct verdicts, planted problems found, misses, time and estimated cost, with the date and the exact model names.
- The default model in `review.sh` and in the action is the one the selection rule picks from that table.
- `check.sh` is gone, and every document that named it points to the new command.

### Key Discoveries:

- promptfoo 0.128.0 supports a custom JavaScript provider whose `callApi` returns `output`, `error`, `cost`, `tokenUsage` and `metadata`. `promptfoo eval` has `--repeat`, `--no-cache`, `--filter-providers`, `--max-concurrency` and `--retry-errors`, and exits with 100 when a test fails.
- Its dependency tree is 646 packages with 0 known vulnerabilities (`npm audit`, 2026-12-30), so the required check `dependencies` should pass.
- A realistic hidden bug exists at the sample commit: `SavedMap.MaxRoomBytes` is calculated from `MapSize.MaxRoomCount` (`api/Data/SavedMap.cs:17`) and sets the size of the `Rooms` column (`api/Data/AppDbContext.cs`). Raising the room limit without a migration leaves the database column at 60 bytes, so saving a map with 13 or 14 rooms fails.

## What We're NOT Doing

- No model comparison in CI and no scheduled runs: every review uses the plan limit. CI runs only the free tests.
- No models from other providers, no OpenRouter, no API key.
- No change to `prompt.md`, `schema.json` or the review rules. Weak results are noted, not fixed here.
- No AI grading of the reviews. Checks are plain text and verdict comparisons, and a person reads the reviews.
- No raw promptfoo output in the repo, and no promptfoo cloud sharing.
- Not making `ai-review` a required check, and not the two open suggestions from `ci-cd-code-review`.

## Implementation Approach

promptfoo only organises the runs. A small provider prepares the worktree, calls `review.sh` with `REVIEW_MODEL` and returns the review, so the comparison tests exactly what the pipeline runs. The expected results live in one module that promptfoo, the summary and the free tests all use.

**What counts as a miss.** Each review has one check for the verdict and one for each planted problem: 5 for the flawed sample, 2 for the harder one, 1 for the clean one. That is 8 checks per round and 24 per model. A review that ends without a result because of the time limit, the turn limit or an invalid answer misses all checks of its sample.

**What does not count.** Any other failure, such as the plan limit, a login problem or a network error, is an error. It says nothing about the model and that review is run again.

**Selection rule.** Take the cheapest model with no misses, by average estimated cost per review. If every model misses something, take the one with the fewest misses, and the cheaper one on a tie.

## Critical Implementation Details

- **State sequencing** — the harder sample and its checks are committed in Phase 1, before any comparison. They change afterwards only if the sample itself is wrong, never to separate the models. If a check misreads a correct review because it is worded differently, fix the check and grade the saved answers of all models again; no new reviews are needed.
- **Timing & lifecycle** — reviews run up to three at a time, but `git worktree add` and `remove` must run one after another, because they write to the same repository.
- **Debug & observability** — take the duration from Claude's own answer, not from promptfoo, so the time for preparing the worktree is not counted.

## Phase 1: Build the comparison

### Overview

Everything needed to run the comparison, tested for free with a fake `claude`, plus one real trial with Sonnet.

### Changes Required:

#### 1. Save Claude's full answer

**File**: `reviewer/review.sh`, `reviewer/review.test.mjs`

**Intent**: Let a caller get the cost, duration and exact model of a review. The pipeline does not use this.

**Contract**: Optional environment setting `REVIEW_RESULT_FILE`. When set, Claude's raw answer is copied there as soon as Claude ends, also when the review then turns out to be invalid. Exit codes and standard output stay the same; if the file cannot be written, the script ends with code 5. When unset, nothing changes. Documented in the header of the script.

#### 2. The harder sample

**File**: `reviewer/samples/hard.diff`

**Intent**: One subtle bug that a reviewer sees only after opening another file. The change raises the room limit from 12 to 14 and looks complete, but has no migration for the column that depends on it.

**Contract**: Applies to commit `1e6340f`. It updates `MapSize` (limit and the size table), the validation message, the OpenAPI document, `MAX_ROOM_COUNT` in `web/app/api/client.ts` and the range in `api/AGENTS.md`. It builds, contains no other planted problem, and does not hint at the bug in a comment, the title or the description. Expected: `fail`, naming the missing migration or the `Rooms` column that is too small.

#### 3. The promptfoo set

**File**: `reviewer/eval/package.json`, `package-lock.json`, `promptfooconfig.yaml`, `provider.mjs`, `checks.mjs`, `run.sh`, and the root `.gitignore`

**Intent**: Run any selection of models and samples with one command, and keep the expected results in one place.

**Contract**:
- `package.json`: private, `promptfoo` pinned to exactly `0.128.0`, its own lock file. The pipeline never installs it.
- `promptfooconfig.yaml`: three providers labelled `haiku`, `sonnet` and `opus`, all using `provider.mjs`; one test per sample.
- `provider.mjs`: creates a worktree at the sample commit, applies the sample, runs `review.sh --diff` without a pipe, always removes the worktree, and returns the review with cost, duration and exact model name. Results are split into review, miss and error as described in Implementation Approach. An unknown failure is an error, never a miss.
- `checks.mjs`: for each sample its title, expected verdict and planted problems. A problem counts as named when the summary has the file and the telling detail, ignoring upper and lower case; a detail can list several accepted wordings. It takes over the expectations from `check.sh`.
- `run.sh`: passes its arguments to `promptfoo eval` and sets no cache, no sharing, no telemetry, no update check, and a promptfoo data folder inside `reviewer/eval/results/`. That folder is ignored by git.

#### 4. The summary

**File**: `reviewer/eval/summary.mjs`

**Intent**: Turn saved results into the table and apply the selection rule, so the choice is calculated and not typed by hand.

**Contract**: Reads one or more promptfoo result files, grades the saved answers with `checks.mjs`, and prints Markdown: per model the correct verdicts, problems found per sample, misses, median and longest time, average estimated cost and exact model name, then the chosen model. It refuses to choose, and says what is missing, when a model does not have exactly three graded reviews per sample.

#### 5. Free tests, CI and the end of `check.sh`

**File**: `reviewer/eval/eval.test.mjs`, `reviewer/review.test.mjs`, `reviewer/check.sh` (removed), `.github/workflows/ci.yml`

**Intent**: Test the provider, the checks and the summary without the model and without installing promptfoo, and move over what the tests of `check.sh` protect.

**Contract**: `node --test` with a fake `claude` on a throwaway repository, as in `review.test.mjs`. The CI job `reviewer` runs the new file too; the job name stays the same, because it is a required check.

#### 6. Documents

**File**: `reviewer/README.md`, `AGENTS.md`

**Intent**: Say how to compare models and what to run after a prompt change.

**Contract**: Every mention of `check.sh` is replaced by the new command limited to one model and one run (3 reviews). The README explains that the cost is an estimate at API prices that is not billed on the plan. Archived changes stay untouched.

### Success Criteria:

#### Automated Verification:

- All reviewer tests pass: `node --test reviewer/review.test.mjs reviewer/publish.test.mjs reviewer/workflows.test.mjs reviewer/eval/eval.test.mjs`
- Shell scripts parse: `bash -n` on `reviewer/*.sh` and `reviewer/eval/*.sh`
- The harder sample applies to `1e6340f` and builds, and `dotnet ef migrations has-pending-model-changes` reports a missing migration there
- promptfoo runs the whole set with a fake `claude`, and `--retry-errors` repeats only the reviews that ended in an error
- No known vulnerabilities: `npm audit` in `reviewer/eval`
- No mention of `check.sh` outside `context/`
- One real trial with Sonnet on all three samples finishes with three graded reviews

#### Manual Verification:

- The three reviews from the trial make sense, and the checks graded them correctly
- The harder sample looks like a normal change and gives no hint of the bug

**Implementation Note**: After this phase and its automated checks, pause for the manual confirmation, then run `/10x-impl-review reviewer-model-comparison phase 1` before Phase 2.

---

## Phase 2: Run it and choose the model

### Overview

27 reviews, the results table, and the new default model.

### Changes Required:

#### 1. The comparison run

**File**: none (saved results stay in `reviewer/eval/results/`)

**Intent**: Collect three reviews per model and sample under the same conditions.

**Contract**: One model at a time, three runs each, so a plan limit stops between models or is repeated with `--retry-errors`. The trial reviews from Phase 1 do not count. Prompt, samples and Claude Code version stay the same for all 27 reviews.

#### 2. The results

**File**: `reviewer/eval/RESULTS.md`

**Intent**: Record the evidence for the choice.

**Contract**: The table and the chosen model from `summary.mjs`, plus the date, the Claude Code version, the commit, every miss in one line, and the limits of the test: three samples, three runs, estimated cost. No raw answers and no local paths.

#### 3. The default model

**File**: `reviewer/review.sh`, `.github/actions/ai-reviewer/action.yml`, `reviewer/README.md`, and tests that name the default

**Intent**: Use the model the rule picked. If it is Sonnet, only the README changes and says why.

**Contract**: The same model name in both defaults, with a test that fails when they differ. The README links to `RESULTS.md`. The pipeline takes its scripts from `main`, so the new model reviews pull requests only after the merge.

### Success Criteria:

#### Automated Verification:

- `summary.mjs` finds exactly three graded reviews per model and sample, and names one model
- The default model is the same in `review.sh` and `action.yml`, and equals the one in `RESULTS.md`
- All reviewer tests pass: `node --test reviewer/review.test.mjs reviewer/publish.test.mjs reviewer/workflows.test.mjs reviewer/eval/eval.test.mjs`

#### Manual Verification:

- Every miss was read and is a real miss, not a check that misread the review
- The owner agrees with the chosen model

**Implementation Note**: After this phase, run `/10x-impl-review reviewer-model-comparison phase 2`, then open the pull request.

---

## Testing Strategy

### Unit Tests:

- `review.sh`: the full answer is saved after a good, an invalid and a failed review; nothing changes without the setting; an unwritable path gives code 5.
- Provider: review, miss and error are told apart, with the plan limit as an error; the right model is passed on; the worktree is removed after success, failure and a sample that does not apply.
- Checks: each missing file or detail is reported; other accepted wordings count; a wrong verdict is a miss on all three samples.
- Summary: cheapest model without misses; fewest misses when nobody is perfect; a tie goes to the cheaper one; incomplete results give no choice.

### Integration Tests:

- promptfoo with a fake `claude` over all models and samples, run locally because CI does not install promptfoo.

### Manual Testing Steps:

1. Read the three trial reviews and compare them with their grades.
2. After the comparison, read every review that has a miss.
3. After the merge, check that the next pull request is reviewed by the chosen model.

## Performance Considerations

30 real reviews in total (3 in the trial, 27 in the comparison) plus the AI review of the pull request, all on the plan limit. Usage credits are off, so a full limit stops the run and cannot cost money.

## Migration Notes

None. To go back to another model, change the two defaults, or set `REVIEW_MODEL` for one run.

## References

- Change notes: `context/changes/reviewer-model-comparison/change.md`
- The reviewer: `context/archive/2026-12-29-ai-code-reviewer/plan.md`
- The pipeline: `context/archive/2026-12-29-ci-cd-code-review/plan.md`
- Test pattern with a fake `claude`: `reviewer/review.test.mjs`
- promptfoo: https://www.promptfoo.dev/docs/providers/custom-api/ and https://www.promptfoo.dev/docs/usage/command-line/

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Build the comparison

#### Automated

- [x] 1.1 All reviewer tests pass — 5b102bf
- [x] 1.2 Shell scripts parse — 5b102bf
- [x] 1.3 The harder sample applies, builds and has a proven missing migration — 5b102bf
- [x] 1.4 promptfoo runs the whole set with a fake `claude`, and `--retry-errors` repeats only errors — 5b102bf
- [x] 1.5 No known vulnerabilities in `reviewer/eval` — 5b102bf
- [x] 1.6 No mention of `check.sh` outside `context/` — 5b102bf
- [x] 1.7 One real trial with Sonnet finishes with three graded reviews — 5b102bf

#### Manual

- [x] 1.8 The three trial reviews make sense and are graded correctly — 5b102bf
- [x] 1.9 The harder sample looks like a normal change and gives no hint of the bug — 5b102bf

### Phase 2: Run it and choose the model

#### Automated

- [x] 2.1 `summary.mjs` finds exactly three graded reviews per model and sample, and names one model — bdf7391
- [x] 2.2 The default model is the same in `review.sh`, `action.yml` and `RESULTS.md` — bdf7391
- [x] 2.3 All reviewer tests pass — bdf7391

#### Manual

- [x] 2.4 Every miss was read and is a real miss — bdf7391
- [x] 2.5 The owner agrees with the chosen model — bdf7391
