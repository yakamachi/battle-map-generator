# Architecture report: module 4 (10xArchitect)

Built only from the artifacts linked below. Date: 2026-12-29.

## 1. Projects

| Project | Stack | Scale | Used for |
| --- | --- | --- | --- |
| [Excalidraw fork](https://github.com/yakamachi/excalidraw) | TypeScript, React, pnpm monorepo | About 820 TypeScript files, 270,000 lines | L2, L3, L4 |
| Battle Map Generator (this repository) | ASP.NET Core, React Router, SQL Server | About 2,000 lines in `api/`, 2,400 in `web/`, without tests and generated code | L5 |

Excalidraw was unfamiliar code. L5 moved to my own project because it compares product documents with code, and this one has a PRD and a history of decisions.

**Artifacts:** [repo map](https://github.com/yakamachi/excalidraw/blob/architect/repo-map/context/map/repo-map.md) · [research](https://github.com/yakamachi/excalidraw/blob/architect/extract-export-layout/context/changes/export-flow-analysis/research.md) · [plan](https://github.com/yakamachi/excalidraw/blob/architect/extract-export-layout/context/changes/refactor-opportunities/plan.md) · [finished refactor](https://github.com/yakamachi/excalidraw/pull/1) · [domain notes](domain/01-domain-distillation.md)

## 2. Project map (L2, Excalidraw)

- **Structure:** an editor library with the excalidraw.com app on top. Lower packages never import the editor at runtime.
- **Local centre:** `App.tsx`, 11,593 lines, touched by 123 of 322 counted commits.
- **Highest risk:** arrow binding. 54% of its commits are fixes, and its files sit in a 15-file import cycle.
- **Entry points:** `packages/excalidraw/index.tsx` for the public API, `scene/export.ts` for export.
- **Unknowns:** npm users of the library, and files that should change together but do not.

## 3. Feature analysis (L3, image export)

**Why this flow:** the map put it on the watch list, not among the top risks. It is public API, its commits were rising after a recent rewrite, and it has a clear boundary.

**Overview:** the export dialog collects the options and shows a preview. `exportCanvas` turns editor state into a config, and `exportScene` picks the format. Canvas, PNG, JPEG and SVG all pass through one function, `configExportDimension`, which sets the size. A file or clipboard content comes back.

**Technical debt:**

- That function loaded fonts, restored elements and calculated sizes together, in 318 lines.
- It overwrote its own config while reading it: 15 assignments, **confirmed with ast-grep**, as were its two callers.
- Two public options, `widthOrHeight` and `origin: "content"`, had no tests.

## 4. Refactoring plan (L4)

**Chosen option:** move the size calculation into a pure function, `getExportLayout`, in its own file. The public API stays the same.

**Not doing:** rounding SVG sizes, changing the public API, refactoring the dialog, or opening a pull request to Excalidraw.

| Phase | Work | Verified by |
| --- | --- | --- |
| 1 | Tests that record today's behaviour | 11 of 11 deliberate breaks caught |
| 2 | Move the calculation unchanged | Full suite; 4,000 old-versus-new comparisons identical |
| 3 | Name the steps, remove the duplicate formula | Full suite; 300,000 layouts identical; manual export at 1×, 2× and 3× |

The plan was also carried out. The function went from 318 to 147 lines, and all 3,394 active tests pass. The work also exposed two older size bugs, in empty and in completely flat drawings; each has its own fix commit.

**Review:** two separate review agents checked the finished code. They found no regression, but one of the two bugs and several untested rules; I had these fixed. [Review](https://github.com/yakamachi/excalidraw/blob/architect/extract-export-layout/context/changes/refactor-opportunities/reviews/impl-review.md)

**Limits:** the plan itself had no separate review before the work began, and the last fixes had no second independent review.

## 5. Domain (L5, Battle Map Generator)

**Language:** battle map, encounter (skirmish or boss fight), boss arena, seed, library. "Map" has two meanings: a layout just generated, and a titled item that someone owns.

**Largest gaps between documents and code:**

- The PRD says the boss arena is "clearly larger" than other rooms. The code only requires one square more. In 11,000 sampled maps with a Large boss, 28% had an ordinary room at least 80% as big as the arena.
- The PRD says a map is always consistent. A map loaded from storage is checked for format only: one with a walled-up door was accepted. No real map is known to be damaged.

**Invariant #1:** a battle map is always whole, meaning that rooms and squares agree and everything is reachable. It belongs to a proposed `BattleMap` aggregate, used both for generating and for loading. [Plan](domain/02-invariant-aggregate-refactor.md)

**Anti-Corruption Layer:** Entity Framework reaches three areas: startup, storage and the saved-map endpoints. A small library port would keep it out of the endpoints and put "only the owner sees a map" in one place. [Plan](domain/03-anti-corruption-layer.md)

**Review:** a separate agent reviewed both plans and asked for a revision. The corrected plans keep the design, but recommend a much smaller first step for each. Neither plan has been built. [Review](domain/reviews/plan-review.md)

## 6. Decisions that are mine

**Export instead of arrows.** The map ranked arrows as the bigger risk, and I still chose export. Time was short, and export needed essential work that would benefit the project. I believe it is one of the features people use most; that is my judgement, not something I measured.

**Extracting the size calculation.** The code was messy, with several responsibilities in one place. Separating them makes more unit tests possible, guards against regressions, and makes the code more readable and less of a black box.

**Accepting the risk.** AI estimated the cost and risk as low, and I agreed. I work on Linux, where my options for manual testing in Chrome are limited, so I wanted a change that automated tests could mostly verify.

**Changing projects for L5.** I chose a project with real product documents over inventing the intentions behind Excalidraw.

**"A map is always whole" as rule #1.** I go to the tool to get a map, and I should get one I can use, not something I still need to fix after saving it. Then I can think about the story I want to tell instead of preparing materials. The finished tool should include more, such as traps and puzzles; this rule covers only the layout underneath.

**Entity Framework as the thing to separate.** The current code was a good choice for its time: LINQ is already an abstraction, and the methods are small. But an API that returns your own list, and not everybody else's, is a general rule. It belongs in one place that covers every query, instead of being repeated in each. For me that is about simplicity, readability and separation as well as safety. I proposed a global filter as the first step, in place of the helper the review suggested.

**After the reviews.** I chose to fix the findings now, leave the handling of invalid sizes for a separate change, and keep the full L5 design as the target with the smaller step first.

**What AI did:** it gathered the evidence, ranked the options, and wrote the code and the first version of these documents. I chose the flow and the option, approved the plan and each phase, and checked the exported images. The course skills were used only for the two final reviews; the earlier steps followed the lesson prompts without running the skills.
