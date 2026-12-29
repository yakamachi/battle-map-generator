# AI Code Reviewer — Plan Brief

> Full plan: `context/changes/ai-code-reviewer/plan.md`

## What & Why

A small script that has Claude review a git diff and return scores, a pass/fail verdict and a summary. It is the 10xDevs M5L2 step towards the 10xChampion badge, and M5L3 will run it on every pull request.

## Starting Point

There is no AI reviewer today; the roadmap lists it as parked. The project's rules are already written down in the `AGENTS.md` files and `lessons.md`, so the reviewer can check changes against them.

## Desired End State

`reviewer/review.sh --base origin/main` reviews the current branch and prints JSON. `reviewer/check.sh` proves it works: a diff with four planted flaws fails and a clean one passes. It costs nothing beyond the Claude Pro plan.

## Key Decisions Made

| Decision | Choice | Why |
| --- | --- | --- |
| Tool | Bash and `claude -p` | It is part of the Agent SDK, and one call needs no TypeScript package |
| Payment | Claude Pro login, API keys removed from the run | No per-token bill |
| Context | Matching rule files plus read-only repo access | Many bugs depend on code outside the diff |
| Isolation | `--restricted`, no shell, no internet, no project hooks | A pull request must not be able to control its own reviewer |
| Fail when | Bug, security problem or broken written rule | Every block has a concrete reason to fix |
| Large diffs | Over 150 KB: error, no verdict | Never claims to have reviewed code it did not see |
| Skipped files | Lock files, generated files, fixture grids, change plans in `context/` | Saves plan usage; the reviewer is told what was skipped |
| Samples | One flawed, one clean | Also catches a reviewer that rejects everything |
| Summary language | English | Matches the code, commits and pull requests |

## Scope

**In scope:**
- `review.sh`, prompt, schema, skip list and free tests
- Two sample diffs and a check against the real model
- README, `AGENTS.md` and roadmap updates

**Out of scope:**
- GitHub Actions, PR comments, labels and the merge gate (M5L3)
- promptfoo, OpenRouter and other models
- The .NET 11 upgrade

## Architecture / Approach

Diff → skip list and size check → matching rule files added → one locked-down Sonnet run that can read the repo → output validated → JSON on stdout. Errors use their own exit codes, so they can never look like a verdict.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Reviewer script | `review.sh`, prompt, schema, skip list and tests with a fake `claude` | A missing flag would weaken the isolation, so tests pin every one |
| 2. Samples and real check | Flawed and clean samples, `check.sh`, docs | Model answers vary, so the check must pass twice in a row |

**Prerequisites:** Claude Code logged in with the Pro plan, `jq` and `git`. All are in place.
**Estimated effort:** two small phases, each followed by a review.

## Open Risks & Assumptions

- Reviews share the Pro limit with normal Claude Code work.
- The model can still miss bugs or raise false alarms; the samples show it works, not that it is always right.
- The CI token has not been tested with the locked-down mode. That is M5L3's first task.
- Docs-only pull requests produce no verdict, so M5L3 must decide how CI treats them.

## Success Criteria (Summary)

- The flawed sample fails and all four problems are explained correctly.
- The clean sample passes with fair comments.
- No extra charges appear on the Claude usage page.
