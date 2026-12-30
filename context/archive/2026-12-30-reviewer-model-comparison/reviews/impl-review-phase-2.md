<!-- IMPL-REVIEW-REPORT -->
# Implementation Review: Reviewer Model Comparison

- **Plan**: context/changes/reviewer-model-comparison/plan.md
- **Scope**: Phase 2 of 2
- **Reviewed phases**: 2
- **Date**: 2026-12-30
- **Verdict**: APPROVED
- **Findings**: 0 critical, 2 warnings, 3 observations

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| Plan Adherence | PASS |
| Scope Discipline | PASS |
| Safety & Quality | WARNING |
| Architecture | PASS |
| Pattern Consistency | PASS |
| Success Criteria | PASS |

Automated criteria rerun on a clean copy of bdf7391: 242 of 242 tests pass and the saved results still choose `haiku`. The table in `RESULTS.md` was recomputed from the raw results without `summary.mjs`, and every cell matches.

## Findings

### F1 — RESULTS.md does not say that Haiku gets side remarks wrong

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/RESULTS.md:21
- **Detail**: The planted problems were right, but Haiku made wrong statements around them. Confirmed: it quotes "12 rooms × 5 bytes" from `api/AGENTS.md`, which does not contain it; it says a test for another account's map is missing, although `SavedMapEndpointTests.cs:97` has it; it suggests a test for the largest map that the diff already contains. It never said that CI's migration check will fail, while Sonnet and Opus did in 3 of 3 reviews. The owner chose Haiku before this was known.
- **Fix A ⭐ Recommended**: Keep Haiku, as the rule says, and record this weakness.
  - Strength: Every verdict and planted problem was right, and the rule was set before the run.
  - Tradeoff: Its suggestions need checking before anyone acts on them.
  - Confidence: MEDIUM — three samples.
  - Blind spot: How it does on large pull requests.
- **Fix B**: Go back to Sonnet and record why the rule was not followed.
  - Strength: No comparable mistakes were found in its nine reviews, and it explained more.
  - Tradeoff: More plan usage, about twice the time, and a choice against the rule.
  - Confidence: MEDIUM — same small test.
  - Blind spot: Sonnet's reviews were not checked line by line.
- **Decision**: FIXED via Fix B — the owner chose Sonnet after learning this. This replaces the plan's "the default model is the one the rule picks": `RESULTS.md` names both the rule's pick and the model in use, with the reasons

### F2 — No sample tests for false alarms

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/RESULTS.md:26, context/foundation/infrastructure.md:156
- **Detail**: Haiku listed a missing test as blocking in 2 reviews. The only sample that should pass is itself an added test, so "9 of 9" says nothing about a correct change with a small test gap. Whether Haiku would fail such a change is not known. The plan is to make `ai-review` required later, and then a false alarm would block a merge.
- **Fix**: Name this gap in `RESULTS.md`, and say in `infrastructure.md` to look for false alarms before making the check required.
  - Strength: The real pull requests before that step are the test, at no extra cost.
  - Tradeoff: The question stays open until then.
  - Confidence: HIGH — the check blocks nothing today.
  - Blind spot: Few pull requests may come before the step.
- **Decision**: FIXED — named in RESULTS.md and infrastructure.md

### F3 — The new test compares the defaults, not what the pipeline passes on

- **Severity**: 👀 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: reviewer/eval/eval.test.mjs:90
- **Detail**: A `model:` input in `ai-review.yml` or a fixed `REVIEW_MODEL` in the action would change the model and keep the test green. A name with a hyphen gives an unhelpful error.
- **Fix**: Check both places too, accept hyphens, and name the file when nothing is found.
- **Decision**: FIXED — the test checks both places, accepts hyphens and names the file

### F4 — The instructions stop before the last step

- **Severity**: 👀 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: reviewer/README.md:108, reviewer/eval/run.sh:5
- **Detail**: The README does not say what to update after a new comparison, and the example in `run.sh` still names Sonnet.
- **Fix**: Add one sentence with the places to update, and change the example.
- **Decision**: FIXED — README completed; the example in run.sh names Sonnet, which is the model in use again

### F5 — Three sentences in RESULTS.md are not exact

- **Severity**: 👀 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: reviewer/eval/RESULTS.md:23
- **Detail**: The prompt says that *small* test gaps never block *unless a written rule requires them*. Sonnet and Opus did not list a missing test as blocking in any review, not only on one sample. The cost depends on caching: the first Opus review of the clean sample cost twice as much as the others.
- **Fix**: Correct the three sentences.
- **Decision**: FIXED
