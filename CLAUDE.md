# CLAUDE.md

@AGENTS.md

<!-- BEGIN @przeprogramowani/10x-cli -->

## 10xDevs AI Toolkit - Module 5, Lesson 5 (Async & Remote Agents)

Delegate a bounded, planned change and come back to review it. Control doesn't disappear; it moves to the task contract, the sandbox setup and the review at the end.

```
/10x-plan -> /goal + /10x-goal-implement (interactive or claude -p) -> review the commits and the manual checklist
```

### Task Router - Where to start

| Skill | Use it when |
| --- | --- |
| `/10x-goal-implement <change-id>` | An approved `context/changes/<id>/plan.md` should run unattended. Pair it with `/goal <condition>`; it commits each phase on green and ends with pending manual checks. |
| `/10x-implement` | You want to steer each phase yourself. |

### Hard rules

- **Delegate only planned work.** No approved `plan.md`, no unattended run.
- **Bound every run.** The `/goal` condition names the finish state and a turn limit.
- **A green run is not a finished change.** Review the commits and work through the manual checklist before merging.
- **Give the sandbox only the secrets and network access the task needs.**
- **Watch parallel and remote runs from one place.** Run each unattended session in its own herdr workspace so you can see which agents are working, blocked or done and step in from the browser (setup in the M2L6 Deep Dive).

<!-- END @przeprogramowani/10x-cli -->

## Phase gate: review before the next phase

After `/10x-implement` finishes a phase (gates green, phase committed), **stop and run `/10x-impl-review <change-id> phase <N>`** before starting phase N+1, and triage its findings. Never chain one phase's implementation straight into the next, even when the user picks "continue" in the next-phase prompt or asks for several phases in a row; offer the review first and continue only once it is done or the user explicitly skips it for that phase.

## Debugging rules

Kept here, outside the 10x-cli block, because the tool replaces that block with every lesson.

- **Evidence before a hypothesis.** Use what the error tracker, the logs, a reproduction and the code each show. Never guess a cause from the stack trace alone.
- **The bug becomes a failing test first.** The fix is done when that test goes from red to green and stays in the suite.
- **Never hide the evidence.** No empty `catch`, no ignored promise rejections, no failures turned into redirects or `200`s, no dropped error causes. If the fix needs a `catch`, it logs or reports the error with its cause.
- **Fix the cause, not the test.** Don't edit an assertion to match the new behaviour unless the requirement itself changed.
