# Open points after the AI review went live

**Live trial, 2026-12-30:** pull request [#33](https://github.com/yakamachi/battle-map-generator/pull/33), closed without merging.

- The flawed sample failed: red check, `ai-cr:failed`, all four planted problems named.
- The unrelated label `question` changed nothing: still red, no new review.
- The clean sample passed: green check, `ai-cr:passed`, the same comment updated.
- A push during a review stopped the older review.
- A pull request with planning documents only ([#34](https://github.com/yakamachi/battle-map-generator/pull/34)) was green with "Nothing was reviewed" and no result label.

**Suggestions from the AI review of pull request 32, not done yet:**

- Only a new push should stop a running review: `cancel-in-progress: ${{ github.run_attempt == 1 }}` in `ai-review.yml`. Today, restarting an old run by hand in the Actions tab stops the current review and is then refused itself, so the newest commit has no review until somebody adds `ai-cr:review`.
- Test the rules that keep the check honest, in `reviewer/workflows.test.mjs`: `ai-review.yml` never listens to `labeled`, the job `ai-review` has no `if`, and "Publish the result" keeps its condition.

**For the owner:** make `ai-review` a required check after a few real pull requests. How: `context/foundation/infrastructure.md`, "AI review".
