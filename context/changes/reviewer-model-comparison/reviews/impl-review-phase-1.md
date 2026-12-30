<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Reviewer Model Comparison

- **Plan**: context/changes/reviewer-model-comparison/plan.md
- **Scope**: Phase 1 of 2
- **Reviewed phases**: 1
- **Date**: 2026-12-30
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 6 warnings, 4 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | WARNING |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automated criteria rerun on a clean copy of 5b102bf: 229 of 229 tests pass, all scripts parse, no `check.sh` outside `context/`. The real trial was not repeated, to save the plan limit.

## Findings

### F1 — The text checks can misjudge a review of the harder sample

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/checks.mjs:22
- **Detail**: "No migration is needed: the Rooms column already has room" in a `fail` review counts as naming the bug. "The database still allows only 60 bytes. Add an EF Core migration" counts as a miss. Both confirmed. The plan only has reviews with a miss read by a person, so a false success could make a cheap model look perfect.
- **Fix**: Accept more correct wordings, and before accepting the choice read every review of the harder sample, plus the flawed-sample reviews of the chosen model and of every cheaper one.
  - Strength: A text search cannot understand a review; a person can. Saved answers can be graded again for free.
  - Tradeoff: 12 to 18 short reviews to read in Phase 2.
  - Confidence: HIGH — both cases reproduced.
  - Blind spot: Wordings nobody has thought of yet; the reading covers them.
- **Decision**: FIXED — more wordings accepted; the reading is queued for Phase 2 (follow-ups/review-fixes.md)

### F2 — Timeouts are missing from the time and cost columns

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/summary.mjs:44, reviewer/eval/provider.mjs:66
- **Detail**: A review stopped at 300 seconds leaves no answer, so its time and cost are dropped silently. With three timeouts, the table still showed a longest time of 20 s. The misses are counted correctly.
- **Fix**: Measure the time around `review.sh` and use it when Claude gives none. Show for how many reviews the cost is known, and refuse to choose when a finished review has no cost.
  - Strength: The table stops hiding the slowest reviews.
  - Tradeoff: The time of a timeout includes about a second of script work.
  - Confidence: HIGH — reproduced.
  - Blind spot: The real cost of a timed-out review stays unknown.
- **Decision**: FIXED — time measured around review.sh; a finished review without a cost blocks the choice

### F3 — A failed cleanup throws away a finished review

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/provider.mjs:121
- **Detail**: If `git worktree remove` fails, its error replaces the review that was already paid for with plan usage.
- **Fix**: Log the cleanup error with its cause, return the review, and let the exit handler try the cleanup again.
- **Decision**: FIXED — the review is kept, the error is logged and the cleanup is tried again at the end

### F4 — Ctrl-C looks like success, and the documented retry does not help

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/run.sh:9, reviewer/README.md:103
- **Detail**: After Ctrl-C, promptfoo exits with 0 and writes no results file. `--retry-errors` finds nothing to repeat. `--resume` does work, but it is not documented.
- **Fix**: Document `run.sh --resume -o results/<model>.json` for interrupted runs and correct the exit code comment.
- **Decision**: FIXED — `--resume` documented and tested with promptfoo; exit code comment corrected

### F5 — A closed terminal or a kill leaves worktrees and running reviews behind

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: reviewer/eval/provider.mjs:32
- **Detail**: The plan says the worktree is always removed, and the old `check.sh` cleaned up on SIGTERM. Now SIGHUP and SIGTERM leave three worktrees, and a SIGTERM to promptfoo alone also leaves three `claude` processes using the plan. Normal Ctrl-C is clean.
- **Fix**: Keep track of the running reviews. On SIGHUP, SIGTERM and exit, stop them and then remove the worktrees. Test it with a signal.
  - Strength: Restores what `check.sh` did.
  - Tradeoff: A few more lines in the provider.
  - Confidence: HIGH — `review.sh` already passes SIGTERM on to `claude`.
  - Blind spot: SIGKILL cannot be handled by any program.
- **Decision**: FIXED — SIGTERM and SIGHUP stop the reviews and clean up; tested

### F6 — Result files do not record the conditions of the run

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/provider.mjs:103, reviewer/eval/summary.mjs:54
- **Detail**: The plan requires the same prompt, samples and Claude Code version for all 27 reviews, but nothing saves or checks them. `REVIEW_TIMEOUT` and the other limits come from the shell. A model with reviews from several exact versions was still chosen (confirmed).
- **Fix**: Save the Claude Code version and a fingerprint of the files that decide a review, clear the `REVIEW_*` limits in the provider, and refuse to choose when conditions or exact model versions are mixed.
  - Strength: The plan's rule is checked by the tool instead of by memory.
  - Tradeoff: Editing the prompt between models means starting again, which is the point.
  - Confidence: HIGH.
  - Blind spot: Changes on Anthropic's side that keep the same model name.
- **Decision**: FIXED — conditions saved with each review; mixed conditions or exact models block the choice

### F7 — The project rules give away half of the hidden bug

- **Severity**: 👀 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Plan Adherence
- **Location**: reviewer/samples/hard.diff, api/AGENTS.md:44
- **Detail**: The reviewer always gets `api/AGENTS.md`, which says that `Rooms` is `varbinary(60)` with 5 bytes per room. The plan wanted a bug that is visible only after opening another file. The missing migration itself still has to be found.
- **Fix A ⭐ Recommended**: Keep the sample and mention this in `RESULTS.md`.
  - Strength: Real pull requests get the same rules, so the test stays realistic. The sample was fixed before the comparison.
  - Tradeoff: It may separate the models less.
  - Confidence: MEDIUM — nobody knows yet how Haiku does.
  - Blind spot: All models may find it.
- **Fix B**: Write another, harder sample before the 27 reviews.
  - Strength: A better chance of seeing a difference.
  - Tradeoff: More work and another trial, and a new sample chosen after seeing Sonnet pass.
  - Confidence: LOW — harder does not have to mean more telling.
  - Blind spot: Same as A.
- **Decision**: FIXED via Fix A — the sample stays; to be mentioned in RESULTS.md (Phase 2)

### F8 — promptfoo still sends one request

- **Severity**: 👀 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/run.sh:13
- **Detail**: The comment says nothing leaves this machine except the reviews. With telemetry off, promptfoo 0.128.0 still reports once that telemetry is off (random ID, version, platform; no review content). Seen by the review agent through a local proxy.
- **Fix**: Correct the comment.
- **Decision**: FIXED — comment corrected

### F9 — Some tests stay green when the code breaks

- **Severity**: 👀 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: reviewer/eval/eval.test.mjs
- **Detail**: Ten deliberate breaks went unnoticed, for example average cost replaced by the first cost, a wrong median, `summary.mjs` reading only the first file, and a hint added to the sample's title.
- **Fix**: Use different, unsorted costs and times in the summary tests, run `summary.mjs` as a command with three files, and compare the title exactly.
- **Decision**: FIXED — nine of the breaks repeated, all caught now. Not covered: the order of worktree commands, the `code === 5` condition and the real sample commit, which a shallow CI checkout does not have

### F10 — Small gaps in the instructions and one hidden error

- **Severity**: 👀 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: reviewer/README.md:104, reviewer/eval/provider.mjs:58, AGENTS.md:32
- **Detail**: (a) `--retry-errors -o` with the wrong name overwrites another model's file; without `-o`, promptfoo updates the right one. (b) `readAnswer` hides why an answer could not be read. (c) An outage of 300 seconds would count as a timeout, so as a miss. (d) Phase 2 does not list `AGENTS.md`, which names Sonnet as the pipeline's model.
- **Fix**: (a) Drop `-o` from the retry command. (b) Report the error when `review.sh` succeeded. (c) Have a person look at every timeout before it counts. (d) Update `AGENTS.md` in Phase 2 if the model changes.
- **Decision**: FIXED — (a) and (b) in code and README, (c) and (d) queued for Phase 2
