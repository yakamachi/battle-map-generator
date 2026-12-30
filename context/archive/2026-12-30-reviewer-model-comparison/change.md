---
change_id: reviewer-model-comparison
title: Compare Claude models as the AI reviewer with promptfoo
status: archived
created: 2026-12-30
updated: 2026-12-30
archived_at: 2026-12-30T16:57:22Z
---

## Notes

Compare Haiku, Sonnet and Opus as the AI reviewer with promptfoo on the flawed and the clean sample: pass/fail, time and estimated cost per model, to choose the model from results instead of a feeling, and keep the set as a regression check before prompt changes. promptfoo runs our own reviewer/review.sh on the Claude Pro plan, no API key, telemetry and sharing off. 10xDevs M5L2 task 3, deadline 2027-01-10.

**Checked on 2026-12-30:** the plan allows all three models through `claude -p --restricted`: Haiku 5.5, Sonnet 5.6 and Opus 5.6. promptfoo 0.128.0 supports a custom JavaScript provider with a cost per answer.
