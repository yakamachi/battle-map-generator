# Follow-ups from the Phase 1 review

For the M5L3 change (GitHub Actions workflow), from finding F10:

- Run `node --test reviewer/review.test.mjs` in CI. Today nothing does.
- Pin the Claude Code version. `--restricted` needs 2.1.248 or later; everything so far was tested on 2.1.358.
- Treat only exit code 0 as a review. Exit code 3 (nothing to review) must not count as a pass; decide what a docs-only pull request shows instead.
- Lock files are skipped by the reviewer, so check dependency changes some other way.
- Take the script, prompt and rules from `main` and point `REVIEW_ROOT` at the pull request's code.
- Test `CLAUDE_CODE_OAUTH_TOKEN` together with `--restricted`.
- Never pipe `review.sh` into another command in a workflow step: write to a file and check its exit code (Phase 2 review, F2).
