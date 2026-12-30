# Which Claude model reviews pull requests?

Model in use: `sonnet`

All three models found every planted problem and gave every verdict correctly. The rule set before the run therefore picked the cheapest one, Haiku. The owner decided for Sonnet after reading the reviews, because Haiku's comments were less reliable (see "Why not Haiku").

- **Date:** 2026-12-30
- **Code:** commit a9150d7, 27 reviews: three models, three samples, three runs each
- **Rule:** the cheapest model with no misses, otherwise the one with the fewest misses, and the cheaper one on a tie

## Results

| Model | Correct verdicts | Problems found (flawed) | Problems found (hard) | Misses | Time, median | Time, longest | Estimated cost per review | Exact model |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `haiku` | 9 of 9 | 12 of 12 | 3 of 3 | 0 | 9 s | 19 s | $0.005 | claude-haiku-5-5 |
| `sonnet` | 9 of 9 | 12 of 12 | 3 of 3 | 0 | 20 s | 25 s | $0.107 | claude-sonnet-5-6 |
| `opus` | 9 of 9 | 12 of 12 | 3 of 3 | 0 | 20 s | 24 s | $0.273 | claude-opus-5-6 |

Conditions: Claude Code 2.1.358, reviewer ecdbb865da8b

No misses.

Picked by the rule: `haiku`

## Why not Haiku

The checks count only verdicts and planted problems. Reading the reviews showed more:

- **Wrong side remarks.** Haiku quoted a sentence from `api/AGENTS.md` that is not there, reported a test as missing that exists, and suggested a test that the change already had. No comparable mistakes were found in the reviews by Sonnet and Opus.
- **Stricter than the prompt.** In 2 of its 3 reviews of the harder sample it listed a missing test as a blocking problem. `prompt.md` says that small test gaps never cause a `fail` unless a written rule requires the test. Sonnet and Opus did not do this in any review.
- **Less complete.** It never said that the migration check in CI would fail on the harder sample. Sonnet and Opus said it in all three reviews.

Sonnet costs more of the plan limit and takes about twice as long. Opus showed no advantage over Sonnet here and costs more.

## Limits of this test

- Three samples and three runs are few. A tie here does not mean that the models are equally good.
- **False alarms are hardly tested.** The only sample that should pass is an added test. There is no correct change with a small test gap.
- The harder sample is easier than planned: the reviewer always gets `api/AGENTS.md`, which already mentions the 60-byte column.
- The cost is Claude Code's estimate at API prices, and it depends on caching: the first Opus review of the clean sample cost twice as much as the next two. On the Claude plan nothing is billed.
- The names `haiku`, `sonnet` and `opus` will later point to newer models. These results belong to the exact models in the table.

How to run it again: `reviewer/README.md`, "Checking the real model".
