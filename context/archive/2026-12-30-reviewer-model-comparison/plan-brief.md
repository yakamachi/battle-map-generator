# Reviewer Model Comparison — Plan Brief

> Full plan: `context/changes/reviewer-model-comparison/plan.md`

## What & Why

Compare Haiku, Sonnet and Opus as the AI code reviewer, so the pipeline's model is chosen from results instead of a feeling. The same set then serves as the check to run after a prompt change. It is also the last open practical task of 10xDevs M5L2.

## Starting Point

The reviewer works and reviews every pull request with Sonnet, but nobody has compared it with other models. `reviewer/check.sh` tests one model on two samples, and Sonnet already finds everything in them.

## Desired End State

One command runs our own `review.sh` with any of the three models on three samples. A table in the repo shows verdicts, problems found, time and estimated cost per model, and the pipeline uses the model that the rule below picks.

## Key Decisions Made

| Decision | Choice | Why |
| --- | --- | --- |
| Samples | Flawed, clean and a new harder one | With the first two alone, all models could score 100%. |
| Hidden bug | Room limit raised without the database migration it needs | It shows only after opening another file, and a tool can prove it is real. |
| Runs | 3 per model and sample, 27 reviews | Shows whether a model finds a bug every time or only sometimes. |
| Winner | Cheapest model with no misses; otherwise the fewest misses, cheaper on a tie | The rule is set before anyone sees the results. |
| What is a miss | Wrong verdict, unnamed problem, timeout or invalid answer; never the plan limit | A full plan limit says nothing about the model. |
| `check.sh` | Replaced by the new set | The expected results live in one place. |
| Where it runs | By hand, only free tests in CI | Every real review uses the plan limit. |

## Scope

**In scope:** a setting in `review.sh` that saves Claude's full answer, the harder sample, `reviewer/eval/` with promptfoo, free tests in CI, the results table, the default model, documents.

**Out of scope:** other providers or API keys, comparison runs in CI, prompt changes, AI grading, sharing results through promptfoo, making `ai-review` required.

## Architecture / Approach

promptfoo → small provider → temporary worktree with the sample → `review.sh` with the chosen model → checks on verdict and summary → summary table and chosen model. `review.sh` is the same script the pipeline runs. promptfoo has its own folder and lock file, so the pipeline never installs it.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Build the comparison | The set, the harder sample, free tests, a real trial with Sonnet | A check that misreads a correct review |
| 2. Run it and choose the model | 27 reviews, `RESULTS.md`, the default model | The plan limit interrupts the run |

**Prerequisites:** Claude Code logged in with the Pro plan, usage credits off, the full history of `main`.
**Estimated effort:** two small phases, each with a review, and one pull request. 30 real reviews in total.

## Open Risks & Assumptions

- Three samples are a small test. All models may still score the same, and then the cheapest wins.
- The cost is Claude's own estimate at API prices. Nothing is billed on the plan.
- Results belong to the exact model versions on that day. The names `haiku`, `sonnet` and `opus` will later point to newer ones.
- The run may need more than one usage window.

## Success Criteria (Summary)

- The table has three reviews per model and sample, and every miss was read by a person.
- The default model in the script and in the pipeline is the one the rule picked.
- After a prompt change, one command checks the reviewer on all three samples.
