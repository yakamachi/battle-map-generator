<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: AI Code Reviewer Implementation Plan

- **Plan**: context/changes/ai-code-reviewer/plan.md
- **Scope**: Phase 2 of 2, plus the Phase 1 review fixes (df74800)
- **Reviewed phases**: 2
- **Date**: 2026-12-29
- **Commits**: b3d039f, df74800
- **Verdict**: APPROVED
- **Findings**: 0 critical, 2 warnings, 6 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | WARNING |

## Evidence and limits

- All six automated criteria were rerun and pass: 86/86 script tests, 110/110 web tests with the clean sample applied, both samples apply, no worktrees left behind.
- `check.sh` passed twice more. In all four runs with the real model, the flawed sample failed with all four problems explained and the clean sample passed.
- Manual checks 2.7 to 2.10 were confirmed by the owner in the session.
- Every Phase 1 fix solves its finding, except for one more signal (F5 below). No way was found for `review.sh` to exit 0 without a validated review.
- Commit 1b622b9 (debugging rules in CLAUDE.md) is outside the plan and was approved by the owner. The four rules are identical to the ones that were lost.
- F5, F7 and parts of F6 come from reading the code and were not reproduced.

## Findings

### F1 — check.sh can pass without the problems being found

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: reviewer/check.sh:51
- **Detail**: It only looks for the four file names anywhere in the summary. A review that blocks on one problem and merely mentions the other files would pass, yet the README and the script header say all four problems are named. The four real runs did explain all of them.
- **Fix**: Also require a term specific to each flaw (`OwnerId`, `Random.Shared`, `Math.random`, `redirectIfSessionExpired`), and say in both texts that a person still has to read the reasons.
- **Decision**: FIXED

### F2 — The first README example hides failures

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/README.md:15
- **Detail**: `review.sh ... | jq` returns the exit code of `jq`, so a refused review ends with 0. Reproduced with a tiny size limit. The example also never shows the verdict.
- **Fix**: Write to a file, then `&& jq -r '.verdict, .summary'`, and warn about pipes in the M5L3 follow-ups.
- **Decision**: FIXED

### F3 — AGENTS.md suggests CI runs the reviewer tests

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: AGENTS.md:32
- **Detail**: The new line sits directly above "ci.yml runs them on every pull request", but no workflow runs them.
- **Fix**: Add "not run in CI yet".
- **Decision**: FIXED

### F4 — Inaccurate or outdated wording

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: reviewer/README.md:10,19; plan.md, Phase 1
- **Detail**: "Only committed changes are reviewed" is true only for `--base`. "Never billed per token" conflicts with the note on usage credits. The plan does not mention that the Phase 1 fixes now remove all provider settings, refuse hidden code and stop `claude` on interruption.
- **Fix**: Correct both README sentences and add one note to the plan.
- **Decision**: FIXED

### F5 — Closing the terminal may leave claude running

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:147
- **Detail**: Ctrl-C and TERM stop `claude`, but the hangup signal sent when a terminal closes does not, so it could use the plan until the time limit.
- **Fix**: Handle HUP the same way, and add it to the existing signal test.
- **Decision**: FIXED

### F6 — Misleading error messages

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:89,154; reviewer/check.sh:37
- **Detail**: A diff made with `--binary` is refused with a wrong reason, and image names in capitals (`.PNG`) are refused. A killed `claude` is always reported as a timeout. If one sample does not apply in `check.sh`, the next one is reported as broken too. None of these can turn into a pass.
- **Fix**: Give `--binary` its own message, ignore case in image names, say "or was killed", and use a separate folder per sample.
- **Decision**: FIXED (the failed worktree is removed instead: a folder named after the sample would tell the reviewer the answer)

### F7 — No warning about uncommitted changes

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:60
- **Detail**: With `--base`, the diff comes from commits, but Claude reads the files on disk. An uncommitted fix could hide a committed bug.
- **Fix**: Print a warning on stderr when tracked files have uncommitted changes.
- **Decision**: FIXED

### F8 — Test cleanup and gaps

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: reviewer/review.test.mjs:145,230
- **Detail**: When a refusal test fails, its temporary folder stays in `/tmp`. Deleted and renamed images are not tested, and the logic of `check.sh` has no free test.
- **Fix**: Make the cleanup unconditional, and add the image cases and a stubbed `check.sh` test.
- **Decision**: FIXED
