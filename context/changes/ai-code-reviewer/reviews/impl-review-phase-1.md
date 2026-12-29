<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: AI Code Reviewer Implementation Plan

- **Plan**: context/changes/ai-code-reviewer/plan.md
- **Scope**: Phase 1 of 2
- **Reviewed phases**: 1
- **Date**: 2026-12-29
- **Commit**: d07c1f6
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 5 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | WARNING |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

## Evidence and limits

- `bash -n`, the schema check and `node --test reviewer/review.test.mjs` (46/46) pass. The commit holds no `.claude/` or `.10x-cli.json` files. Check 1.5 was confirmed by the owner in the session.
- Symlinks out of the reviewed tree were tried with the real CLI (2.1.358): Read and Grep both refused them.
- F1, F6 and F7 come from reading the code and docs and were **not reproduced** during the review. The auto mode check blocked the review agent's runs for hidden-code cases and for signals, and they were not retried another way. With the owner's approval, the fixes then added tests for these cases, and each fix was broken on purpose to see its test fail.
- CLAUDE.md in the commit is outside the plan, but the owner chose to include it.

## Findings

### F1 — A change can hide its code from the diff

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:53
- **Detail**: `git diff` follows `.gitattributes` in the reviewed tree. A file marked `-diff` or `binary`, or one with a NUL byte, shows only as "Binary files differ" and is not in the skipped list. The prompt tells the model to open such files, but it cannot see removed lines, such as a deleted access check. Not reproduced.
- **Fix**: Find binary entries with `git diff --numstat`. Allow known asset types (images, fonts); for anything else, stop with exit code 5 and name the files.
  - Strength: Never gives a verdict on code nobody saw, like the size limit.
  - Tradeoff: A new kind of binary file stops the review until its extension is added.
  - Confidence: HIGH — documented git behaviour.
  - Blind spot: The fix needs a test with such a file.
- **Decision**: FIXED

### F2 — The skip list hides the reviewer's own rules

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: reviewer/exclude.txt:11,15
- **Detail**: `context/**` includes `context/foundation/lessons.md`, which is sent as trusted rules on every run. A pull request could weaken those rules without the reviewer seeing it. `context/**` and `fixtures/grids/**` also skip any file type, code included. This is a flaw in the plan, not only in the code.
- **Fix**: Skip only `context/changes/**/*.md`, `context/archive/**/*.md` and `fixtures/grids/*.json`, so `context/foundation/` is reviewed.
  - Strength: Rule changes get reviewed, and most planning text is still skipped.
  - Tradeoff: Pull requests that edit foundation docs use a little more of the plan limit.
  - Confidence: HIGH — the paths are read directly from the script.
  - Blind spot: Lock files stay skipped, as agreed, so a malicious dependency change is not reviewed.
- **Decision**: FIXED (plan and brief updated)

### F3 — The time limit can be overrun

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:111
- **Detail**: `timeout` only asks `claude` to stop. In a check, a process that ignored the request for 5 seconds outlived a 1 second limit.
- **Fix**: Use `timeout -k 10` and treat exit 137 as a timeout, with a test.
- **Decision**: FIXED

### F4 — Other billing routes are not removed

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:111
- **Detail**: Only two variables are unset. Settings such as `ANTHROPIC_BASE_URL` or `CLAUDE_CODE_USE_BEDROCK` would still send the review to another provider or bill, against the promise in the script header.
- **Fix**: Unset every `ANTHROPIC_*` and `CLAUDE_CODE_USE_*` variable and extend the test.
- **Decision**: FIXED

### F5 — Score descriptions follow the course template too closely

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: reviewer/schema.json:20
- **Detail**: Nothing is copied, but several descriptions read as translations of the Polish course template. The plan asks for our own words, and the repo is public.
- **Fix**: Rewrite the six descriptions around this project's own concerns.
- **Decision**: FIXED

### F6 — Small gaps in how the diff is collected

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:58
- **Detail**: Submodule changes can be hidden by `.gitmodules`; the base name is checked but then used unresolved; a skipped file that is moved is listed only under its new name; a missing `exclude.txt` is ignored, and its last line is lost without a final newline. Not reproduced, except the last one.
- **Fix**: Add `--ignore-submodules=none` and `--no-renames` for the name lists, use the resolved commit id, and handle both `exclude.txt` cases.
- **Decision**: FIXED

### F7 — Ctrl-C may leave claude running

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:109
- **Detail**: `timeout` puts `claude` in its own process group, so stopping the script may leave it using the plan until the time limit. Not reproduced.
- **Fix**: Run it in the background, wait for it, and pass INT and TERM on.
- **Decision**: FIXED

### F8 — Error output details

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/review.sh:131,148
- **Detail**: A failed final write exits with 1, which is not a documented code. Error text from `claude` can span lines, and GitHub Actions treats a line starting with `::` as a command.
- **Fix**: Exit 5 when the final write fails, and put the error text on one line.
- **Decision**: FIXED

### F9 — Gaps in the tests

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: reviewer/review.test.mjs:283
- **Detail**: The range check is tested for two of the six scores. The tests also read the developer's global git settings, so forced commit signing would break them.
- **Fix**: Test all six scores and ignore global git settings.
- **Decision**: FIXED

### F10 — Notes for M5L3

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: N/A
- **Detail**: CI does not run the reviewer's tests. The workflow must pin a Claude Code version (`--restricted` needs 2.1.248 or later), never treat exit code 3 as a pass, and check lock files some other way.
- **Fix**: Record these in `follow-ups/review-fixes.md` for the M5L3 change.
- **Decision**: RECORDED in follow-ups/review-fixes.md for M5L3
