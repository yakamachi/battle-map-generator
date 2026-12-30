# Which Claude model reviews pull requests?

**Haiku.** All three models found every planted problem and gave every verdict correctly, so the cheapest one wins.

- **Date:** 2026-12-30
- **Code:** commit a9150d7, 27 reviews: three models, three samples, three runs each
- **Rule, set before the run:** the cheapest model with no misses, otherwise the one with the fewest misses, and the cheaper one on a tie

| Model | Correct verdicts | Problems found (flawed) | Problems found (hard) | Misses | Time, median | Time, longest | Estimated cost per review | Exact model |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `haiku` | 9 of 9 | 12 of 12 | 3 of 3 | 0 | 9 s | 19 s | $0.005 | claude-haiku-5-5 |
| `sonnet` | 9 of 9 | 12 of 12 | 3 of 3 | 0 | 20 s | 25 s | $0.107 | claude-sonnet-5-6 |
| `opus` | 9 of 9 | 12 of 12 | 3 of 3 | 0 | 20 s | 24 s | $0.273 | claude-opus-5-6 |

Conditions: Claude Code 2.1.358, reviewer ecdbb865da8b

No misses.

Chosen model: `haiku`

## What the table does not show

- **Haiku was stricter than our prompt allows.** In 2 of its 3 reviews of the harder sample it also listed a missing test as a blocking problem, although `prompt.md` says that test gaps never block. The verdicts were right because of the real bug. On a real pull request this could turn the check red without a good reason. Sonnet and Opus did not do this on that sample.
- A person read all reviews of the harder sample and Haiku's reviews of the flawed one. Every problem counted as found was really explained.

## Limits of this test

- Three samples and three runs are few. A tie here does not mean that the models are equally good.
- The harder sample is easier than planned: the reviewer always gets `api/AGENTS.md`, which already mentions the 60-byte column.
- The cost is Claude Code's estimate at API prices. On the Claude plan nothing is billed.
- The names `haiku`, `sonnet` and `opus` will later point to newer models. These results belong to the exact models in the table.

How to run it again: `reviewer/README.md`, "Checking the real model".
