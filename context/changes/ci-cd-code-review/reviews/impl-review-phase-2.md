<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: AI Code Review in GitHub Actions

- **Plan**: context/changes/ci-cd-code-review/plan.md
- **Scope**: Phase 2 of 3
- **Reviewed phases**: 2
- **Date**: 2026-12-30
- **Commits**: 60b7337
- **Verdict**: APPROVED (F1 should be fixed before the merge)
- **Triage**: 2026-12-30, F1 to F8 fixed.
- **Findings**: 0 critical, 1 warning, 7 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

## Evidence and limits

- Every contract point of Phase 2 matches the plan. Steps 2.1 to 2.5 were checked against the runs and the history of pull request 32.
- 181/181 tests pass, `actionlint` finds nothing, and all 10 checks on the pull request are green.
- No way was found for `ai-review` to end green for code that was not reviewed, apart from the intended "nothing to review".
- F2 and part of F6 were also found by the AI reviewer itself, in its two reviews of pull request 32.
- The race in F1 comes from reading the code and GitHub's docs. It was not reproduced on GitHub.
- Not tried live: a fork, a push during a review, a time limit, and a failed review. The failed review is part of Phase 3.

## Findings

### F1 — A rerun can bring back the result of an older commit

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ai-review-rerun.yml:26, .github/workflows/ai-review.yml:30
- **Detail**: The rerun uses the commit from the moment the label was added. If a push follows within seconds, the old review is restarted, cancels the review of the new commit and puts its label and comment on the new code. The check of the new commit is then cancelled, not green, but it is not required yet. Rerunning an old run by hand in the Actions tab does the same.
- **Fix**: The rerun looks up the newest commit itself, and the review workflow stops at the start if its commit is no longer the newest.
  - Strength: Covers the label and the manual rerun, and an outdated run uses no plan limit.
  - Tradeoff: One more GitHub call per review. If GitHub answers with old data right after a push, the check is red by mistake, never green.
  - Confidence: HIGH — both parts are simple lookups.
  - Blind spot: A manual rerun of an old run still cancels the current review; it only no longer mislabels it.
- **Decision**: FIXED

### F2 — The rerun script has no saved test

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Success Criteria
- **Location**: .github/workflows/ai-review-rerun.yml:27-42
- **Detail**: The script was tried by hand only. F1, F3 and F4 make it longer.
- **Fix A ⭐ Recommended**: Keep the script in the workflow and add `reviewer/rerun.test.mjs`, which reads it from there and runs it with a fake `gh`.
  - Strength: The rerun still needs no checkout, as planned, and can be tested on this pull request.
  - Tradeoff: The test finds the script by its place in the YAML file.
  - Confidence: HIGH — the same was done by hand.
  - Blind spot: None significant.
- **Fix B**: Move it to `reviewer/rerun.sh`.
  - Strength: Same structure as `publish.sh`.
  - Tradeoff: The workflow needs a checkout of `main`, so the rerun cannot be tried before this pull request is merged.
  - Confidence: MEDIUM — works, but is proven only in Phase 3.
  - Blind spot: None significant.
- **Decision**: FIXED via Fix A. 14 tests cover the rerun script and the new check for outdated commits; five deliberate breaks each turned a test red.

### F3 — The rerun can pick another pull request's review

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ai-review-rerun.yml:31
- **Detail**: Reviews are looked up by commit only. If two pull requests have the same newest commit, the wrong one can be restarted.
- **Fix**: Also filter by pull request number. Tried read-only: it finds the run for 32 and nothing for 31.
- **Decision**: FIXED

### F4 — The rerun stops if the label is already gone

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ai-review-rerun.yml:29
- **Detail**: If somebody removes the label before the job starts, the removal fails and no review starts.
- **Fix**: Show a warning and go on.
- **Decision**: FIXED

### F5 — A review that hangs leaves no comment

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ai-review.yml:28,78
- **Detail**: GitHub treats the job's time limit as a cancellation, so the "no review" comment is skipped. The installation and the review have their own limits, so only another part, such as the Node setup, could hang.
- **Fix**: Give the review step its own limit of 10 minutes. Then the step fails and the comment is still written. Correct the comment about cancelled runs.
- **Decision**: FIXED

### F6 — Inaccurate or missing sentences in the docs

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: reviewer/README.md:43-60, .github/workflows/ai-review.yml:42, context/foundation/infrastructure.md:154
- **Detail**: (a) "A pull request cannot change its own reviewer" is too broad: the workflow file itself comes from the pull request. (b) A rerun uses the title and description from when the review first started, not always from the last push. (c) Not mentioned: a rerun without an earlier review fails and asks for a push. (d) Not mentioned: Dependabot pull requests would be red. (e) `infrastructure.md` says that pull requests run only tests.
- **Fix**: Correct or add one sentence each.
- **Decision**: FIXED

### F7 — An old label and comment can stay when no review runs

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/README.md:43-60
- **Detail**: No review runs after a push that causes a merge conflict or has `[skip ci]` in its message, after a change of the target branch, or while the workflow is switched off. The old label and comment then stay, but the new commit has no green check.
- **Fix**: Say in the README that only the check on the newest commit counts, and when to push again.
- **Decision**: FIXED

### F8 — Once required, the check also blocks very large changes

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: context/foundation/infrastructure.md, AI review and risk register
- **Detail**: A diff over 150,000 bytes is always red. Pull request 23 (259,446 bytes) would have been blocked, and 14 (143,217 bytes) was close. A wrong "fail" verdict blocks too, and admins have no override.
- **Fix**: Name both cases and the way out in the risk row: split the change, or remove the check from the required ones for the time being.
- **Decision**: FIXED
