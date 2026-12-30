# Archive SHA repoint: ci-cd-code-review

## 2026-12-30

- **Target**: `origin/main`, snapshot `b94e6e2e37ee9e85a5d068ee75180d139469bb51`
- **Decision**: the owner approved this mapping on 2026-12-30.

**Evidence**

- `0a47dfe` "AI code review in CI, part 1: building blocks (10xDevs M5L3) (#31)" is the squash merge of https://github.com/yakamachi/battle-map-generator/pull/31. `fa57ded` is in its commit list and not on `main`, and the tree of `0a47dfe` is identical to the pull request's last commit `178a446`.
- `b94e6e2` "AI code review in CI, part 2: review every pull request (10xDevs M5L3) (#32)" is the squash merge of https://github.com/yakamachi/battle-map-generator/pull/32. `60b7337` is in its commit list and not on `main`, and the tree of `b94e6e2` is identical to the pull request's last commit `6c9fadd`.

| Row ID | Old suffix | New SHA |
|---|---|---|
| 1.1, 1.2, 1.3, 1.4, 1.6, 1.7 | fa57ded "feat(ci-cd-code-review): building blocks for reviews on pull requests (p1)" | 0a47dfe |
| 2.1, 2.2, 2.3, 2.4, 2.5, 2.6 | 60b7337 "feat(ci-cd-code-review): review every pull request (p2)" | b94e6e2 |

Rows repointed: 12.
