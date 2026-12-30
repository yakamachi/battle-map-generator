# AI Code Review on Every Pull Request — Plan Brief

> Full plan: `context/changes/ci-cd-code-review/plan.md`

## What & Why

Run the AI reviewer from `reviewer/` automatically on every pull request to `main`, with a comment, a label and a check. Today it only runs by hand. This is also the "CI/CD code review pipeline" project for the 10xDevs Champion badge (deadline 2027-01-10).

## Starting Point

`review.sh` is on `main` and tested, and the Claude plan token works on GitHub's machines. CI has six required jobs, but none of them runs the reviewer or its tests.

## Desired End State

| Outcome | Check | Label | Comment |
| --- | --- | --- | --- |
| Review passed | green | `ai-cr:passed` | scores and summary |
| Review failed | red | `ai-cr:failed` | scores and summary |
| Only skipped files changed | green | none | "Nothing to review" |
| Review could not run | red | none | "No review", the reason, how to rerun |

Adding the label `ai-cr:review` runs the review again.

## Key Decisions Made

| Decision | Choice | Why |
| --- | --- | --- |
| Merge gate | Not required at first; the owner makes it required after a few real pull requests | A wrong verdict or a used-up Pro limit must not block merges before the deadline |
| Nothing to review | Green, no label | Docs-only pull requests can still merge, and nothing claims a review |
| Review could not run | Red, no label | A missing review never looks like a pass |
| Comments | One comment, updated | The pull request stays readable |
| When it runs | On opening, reopening and every push | The check always belongs to the latest code |
| Dependency changes | GitHub's dependency review, failing from "high" severity | The AI skips lock files; this is free and uses no Claude limit |
| Rerun | A separate workflow restarts the original run | With the course template, any other label could turn a failed review green |
| Reviewer code | Always taken from `main` | A pull request cannot change the script or rules that judge it |
| Forks | Red check, not reviewed | They get no secret, and a skipped check would count as green |

## Scope

**In scope:**

- `publish.sh` with tests, the review action and two workflows
- CI jobs for the reviewer's tests and for dependencies
- Documentation, a live trial, and archiving both changes

**Out of scope:**

- Making the check required
- Changes to `review.sh` or its prompt
- Dependabot support, inline comments, auto-merge and promptfoo

## Architecture / Approach

```
push -> ai-review.yml -> check out main (reviewer) and pr/ (code, only read)
                      -> ai-reviewer action: install Claude Code, run review.sh
                      -> publish.sh: comment + label + exit code = the check

label ai-cr:review -> ai-review-rerun.yml -> restarts the run above
```

`publish.sh` is the only place that decides between green and red, and it is tested with a fake `gh`.

## Phases at a Glance

| Phase | What it delivers | Key risk |
| --- | --- | --- |
| 1. Building blocks | Tested script, action and two CI jobs, merged to `main` | The dependency check needs the repository's dependency graph switched on |
| 2. Workflows | Reviews and reruns; its own pull request is the first one reviewed | GitHub's built-in token may not be allowed to restart a run |
| 3. Live proof and closeout | Trial pull request with planted bugs, screenshots, both changes archived | An unrelated label turns the check green after all |

**Prerequisites:** the `CLAUDE_CODE_OAUTH_TOKEN` secret (done) and the dependency graph (owner checks the setting).
**Estimated effort:** small. Three pull requests to merge, each followed by an Azure deploy that changes nothing in the app.

## Open Risks & Assumptions

- Reviews share the Pro limit with interactive work, so many small pushes use it up faster.
- Two points are not documented by GitHub and are tested live: restarting a run with the built-in token (Phase 2) and the effect of an unrelated label (Phase 3).
- Someone with push access could edit the workflow to read the secret. Accepted, because only the owner has push access.

## Success Criteria (Summary)

- Planted bugs get a red check that an unrelated label cannot clear, and a fix turns it green.
- A docs-only pull request passes and says that nothing was reviewed.
- The three Champion screenshots come from real runs.
