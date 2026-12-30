---
change_id: ci-cd-code-review
title: AI code review on every pull request in GitHub Actions
status: archived
created: 2026-12-29
updated: 2026-12-30
archived_at: 2026-12-30T13:16:33Z
---

## Notes

Run the AI reviewer from reviewer/ in GitHub Actions on every pull request to main: post the summary as a comment, label the PR passed or failed, turn the verdict into a check that can block merging, and allow a rerun by adding a label. Uses the CLAUDE_CODE_OAUTH_TOKEN secret (Claude Pro plan, no API key). First task: prove that the token works with --restricted in GitHub Actions. Open points are in context/changes/ai-code-reviewer/follow-ups/review-fixes.md. 10xDevs M5L3, deadline 2027-01-10.

**Token test, 2026-12-29: passed.** On `ubuntu-latest` with Claude Code 2.1.358 from npm, `CLAUDE_CODE_OAUTH_TOKEN` works with `--restricted`. `reviewer/review.test.mjs` passed 102/102 in 22 s and `reviewer/check.sh` passed in 35 s; the whole job took about a minute. Run: https://github.com/yakamachi/battle-map-generator/actions/runs/52611408252 (from a temporary branch, since deleted).
