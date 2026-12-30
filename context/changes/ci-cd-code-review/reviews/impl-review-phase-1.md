<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: AI Code Review in GitHub Actions

- **Plan**: context/changes/ci-cd-code-review/plan.md
- **Scope**: Phase 1 of 3
- **Reviewed phases**: 1
- **Date**: 2026-12-30
- **Commits**: fa57ded
- **Verdict**: REJECTED (until F1 is fixed; the other findings do not block)
- **Triage**: 2026-12-30, F1 to F9 fixed, F10 accepted. Nothing blocks the pull request any more.
- **Findings**: 1 critical, 4 warnings, 5 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | FAIL |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | WARNING |

## Evidence and limits

- Every planned part exists, and Phase 2 can use the parts as they are.
- The local criteria pass: `bash -n` on all scripts, 166/166 tests with jq 1.8.2, both YAML files parse. With the jq package of Ubuntu 24.04, 2 of the 64 publish tests fail (F1).
- F1, F2 and F4 were reproduced twice, by the reviewer and in the main session. The default in F3 comes from the action's README. F7, F8 and F9 were reproduced by the reviewer only.
- No way was found for a failed or broken review from `review.sh` to end green.
- Nothing has run on GitHub yet. Steps 1.5, 1.8 and 1.9 are open.

- After the fixes: 79 publish tests and 102 review tests pass with jq 1.8.2 and with the jq package of Ubuntu 24.04. The action's review script was run with a correct checkout, five wrong ones and an answer with an extra field.

## Findings

### F1 — The new CI job fails with Ubuntu's jq

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/publish.sh:126
- **Detail**: jq 1.7 reads raw input in pieces and damages a multi-byte character that crosses a piece boundary in a long line. With Ubuntu 24.04's package, the tests that cut a long summary of "ż" and of "🎲" fail, so the job `reviewer` would be red. In real comments the damage would be rare and cosmetic.
- **Fix**: Read the text with `--rawfile` instead of `-R`. The tests stay as they are.
- **Decision**: FIXED. The test now uses "·", which our own comment prints, instead of "ż".

### F2 — A wrong checkout path ends green as "nothing to review"

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: .github/actions/ai-reviewer/action.yml:13
- **Detail**: GitHub does not enforce `required` on action inputs. With an empty `review-root`, or a folder that is not its own checkout, `review.sh` compares `main` with `main` and exits 3, which is a green check for code nobody reviewed. It takes a wiring mistake in Phase 2.
- **Fix**: Add a `head-sha` input and stop the action unless the checkout in `review-root` is at exactly that commit.
  - Strength: Proves that the pull request's code is what gets reviewed.
  - Tradeoff: One more input for the Phase 2 workflow to pass.
  - Confidence: HIGH — both cases were reproduced.
  - Blind spot: The action itself has not run on GitHub yet.
- **Decision**: FIXED. The Phase 2 part of the plan names the new input.

### F3 — The dependency check ignores development packages

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/workflows/ci.yml:238
- **Detail**: `fail-on-scopes` defaults to `runtime`. A vulnerable `vite`, `vitest`, `playwright` or `sharp` would stay green, although they run in CI and in the deploy build, and the docs promise a check of every added package.
- **Fix**: Set `fail-on-scopes: runtime, development, unknown`.
- **Decision**: FIXED

### F4 — An old "passed" label can survive a failed review

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/publish.sh:137-149
- **Detail**: Old labels are removed after the comment. If `start` could not remove the label and the comment is then refused, the check is red but `ai-cr:passed` stays. The existing test starts without labels, so it cannot see this.
- **Fix**: Remove old labels before the comment and add the new one after it. Start the test with an old label.
- **Decision**: FIXED

### F5 — AGENTS.md says all CI jobs are required

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: AGENTS.md:33
- **Detail**: `reviewer` and `dependencies` become required only in step 1.9.
- **Fix**: Say that these two are required once the owner adds them.
- **Decision**: FIXED

### F6 — Behaviour that no test protects

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: reviewer/publish.test.mjs
- **Detail**: The tests stay green when the script prints GitHub's answer to an updated comment into the job log, drops `--paginate`, lets `start` succeed although GitHub refused, skips a score other than security, or ignores a failed job summary write.
- **Fix**: Add a test for each.
- **Decision**: FIXED. Nine tests added; each of the breaks now turns a test red.

### F7 — Unexpected fields from the model reach the job log unprotected

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: .github/actions/ai-reviewer/action.yml:89
- **Detail**: The step prints every field except the summary, before commands are switched off. An extra field could carry a line that GitHub runs as a log command. Claude Code's schema check should prevent such a field.
- **Fix**: Print the verdict and the six scores by name.
- **Decision**: FIXED

### F8 — publish.sh accepts a file with two reviews

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/publish.sh:76
- **Detail**: A valid pass followed by an invalid second document counts as passed, and scores are not checked to be whole numbers from 1 to 10. `review.sh` cannot produce such a file today.
- **Fix**: Require exactly one document and scores from 1 to 10.
- **Decision**: FIXED

### F9 — A label removed at the same moment turns a pass red

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/publish.sh:57
- **Detail**: If somebody removes the label between the read and the delete, GitHub answers 404 and the script exits 2.
- **Fix**: After a failed delete, read the labels again and stop only if the label is still there.
- **Decision**: FIXED

### F10 — Small remaining limits

- **Severity**: 👁️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/publish.sh, .github/workflows/ci.yml:234, .github/actions/ai-reviewer/action.yml:73
- **Detail**: (a) Rerunning an old commit's run by hand would put its label and comment on the newer code; the comment names the commit. (b) Mentions written as HTML entities are not defused; whether GitHub notifies for them is unknown. (c) The comment is not filtered for secrets; the protection is `--restricted`. (d) A manual CI run on a pull request branch may replace a red `dependencies` result with a skipped one; it needs write access. (e) A description over 128 KiB cannot be passed on and gives a red check.
- **Fix**: Accept all five. Each needs write access, is unlikely, or fails red.
- **Decision**: ACCEPTED. All five, by the owner.
