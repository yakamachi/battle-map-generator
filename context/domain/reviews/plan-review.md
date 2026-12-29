<!-- PLAN-REVIEW-REPORT -->
# Plan Review: battle map aggregate and map library port

- **Plans**: context/domain/02-invariant-aggregate-refactor.md, context/domain/03-anti-corruption-layer.md
- **Mode**: Deep
- **Date**: 2026-12-29
- **Verdict**: REVISE when reviewed; all findings since addressed by the author, without a second review
- **Findings**: 2 critical, 6 warnings, 2 observations
- **Reviewer**: a separate review agent that had not seen the plans before. It built a prototype of both plans in a temporary copy. The author's agent compiled this report.

## Verdicts

| Dimension | Verdict |
|-----------|---------|
| End-State Alignment | FAIL |
| Lean Execution | WARNING |
| Architectural Fitness | PASS |
| Blind Spots | WARNING |
| Plan Completeness | WARNING |

## Grounding

13/13 paths exist, symbols found, no line number wrong, planned names unused. The plans are lesson documents without a `## Progress` section, so `/10x-implement` cannot run them; they would go through `/10x-plan` first.

**What works:** the OpenAPI file came out identical in the prototype, 44,000 generated maps passed every rule, and the saved-map tests passed once F1 was worked around.

## Findings

### F1: Two existing tests now fail because of their date

- **Severity**: ❌ CRITICAL
- **Impact**: 🏃 LOW: quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: api.Tests/SavedMapEndpointTests.cs:23 (existing code; both plans rely on these tests)
- **Detail**: `List_shows_only_own_maps_newest_first` and `Rename_changes_title_and_updated_at_only` fail on unchanged code. The test clock is fixed at 2026-10-17 and sessions last 14 days, so the test's sign-in cookie is probably treated as expired. With today's date all 30 tests pass. CI requires this suite, so the next pull request is expected to fail.
- **Fix**: In a separate change, base the test clock on the current date.
- **Decision**: FIXED on the separate local branch `fix-saved-map-test-clock` (6e7d94e): 30 of 30 saved-map tests and all 214 API tests pass

### F2: "Report only" contradicts the design

- **Severity**: ❌ CRITICAL
- **Impact**: 🔎 MEDIUM: real tradeoff; pause to reason through it
- **Dimension**: End-State Alignment
- **Location**: Plan 02, section 3 and phases 2 and 4
- **Detail**: `Restore` throws and nothing else can build a `BattleMap`, so a damaged map cannot be logged and still open. Phase 2 also blocks a boss row without a boss size, before any reporting.
- **Fix**: Until phase 5, load maps as today and run the check beside it. Leave loading out of phase 2.
  - Strength: Keeps the safe rollout.
  - Tradeoff: Two load paths exist for a short time.
  - Confidence: HIGH: the contradiction is in the plan's own text.
  - Blind spot: The live database was not checked.
- **Decision**: FIXED in the documents

### F3: The two plans are in the wrong order

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW: quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Plan 03, section 5, "Order"
- **Detail**: Plan 03 starts after phase 3 of plan 02 but calls `BattleMap.Restore`, which plan 02 only uses for loading from phase 5. That would switch the check on early.
- **Fix**: Run plan 03 after phase 5 of plan 02.
- **Decision**: FIXED in the documents

### F4: Two rules can break while all tests pass

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW: quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Plan 03, section 5
- **Detail**: Making the list read whole grids, or removing the handling of a delete during a rename, broke no test. Removing the owner filter failed four, so that rule is well protected.
- **Fix**: Add a phase 0 with one test for each before moving code.
- **Decision**: FIXED in the documents

### F5: Some "always true" rules will not stay true

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM: real tradeoff; pause to reason through it
- **Dimension**: End-State Alignment
- **Location**: Plan 02, section 3, "Which rules apply to old maps"
- **Detail**: Terrain (FR-008) puts a chasm inside a room, which breaks "room squares have the room's kind". With loops (FR-007), a walled-up door may leave everything reachable, so it would no longer be noticed. Door rules appear in neither column.
- **Fix**: Call the column "true for every map saved so far", list the door rules, and say which rules FR-007 and FR-008 must revise.
  - Strength: Makes the plan honest about planned features.
  - Tradeoff: None significant.
  - Confidence: HIGH for terrain; MEDIUM for loops, which was reasoned and not run.
  - Blind spot: The design of both features is not decided.
- **Decision**: FIXED in the documents

### F6: The isolation check proves too little

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW: quick decision; fix is obvious and narrowly scoped
- **Dimension**: End-State Alignment
- **Location**: Plan 03, section 4
- **Detail**: The search passes while `Program.cs` still makes three database calls, because their names do not contain the searched text.
- **Fix**: Also require that no file in `api/Maps/` names `AppDbContext`, and state that the three calls may stay.
- **Decision**: FIXED in the documents

### F7: A smaller solution gives most of the value

- **Severity**: ⚠️ WARNING
- **Impact**: 🔬 HIGH: architectural stakes; think carefully before deciding
- **Dimension**: Lean Execution
- **Location**: Both plans
- **Detail**: One function that checks a `GeneratedMap` on load closes the main gap without new types. One private `OwnedBy` helper puts the ownership rule in one place.
- **Fix A ⭐ Recommended**: Keep the aggregate and port as the target design, and add the smaller version as the recommended first step.
  - Strength: Meets the lesson and gives honest advice about what to build first.
  - Tradeoff: The documents describe two sizes of solution.
  - Confidence: HIGH: the smaller version needs only existing code.
  - Blind spot: None significant.
- **Fix B**: Replace both designs with the smaller versions.
  - Strength: Least code.
  - Tradeoff: Drops the aggregate and port that the lesson asks for.
  - Confidence: MEDIUM: may not meet the badge requirement.
  - Blind spot: Exact grading criteria are unknown.
- **Decision**: FIXED via Fix A

### F8: Affected code and behaviour are not mentioned

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW: quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Both plans
- **Detail**: Making the generator internal breaks five test files unless the project exposes it to tests. A damaged map could no longer be renamed. The test helper accepts only today's exception type. A full library would generate a map before refusing it. `api/AGENTS.md` would be out of date.
- **Fix**: Keep the generator public and add the other points to the plans.
- **Decision**: FIXED in the documents

### F9: The types are looser than described

- **Severity**: 🔵 OBSERVATION
- **Impact**: 🏃 LOW: quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Completeness
- **Location**: Plan 02, section 3
- **Detail**: `Encounter` can be extended from outside, accepts an undefined boss size, and a caller could change a map's arrays after the check.
- **Fix**: Add a private constructor, a boss size check and copied arrays.
- **Decision**: FIXED in the documents

### F10: Rollout details and citations are thin

- **Severity**: 🔵 OBSERVATION
- **Impact**: 🏃 LOW: quick decision; fix is obvious and narrowly scoped
- **Dimension**: Blind Spots
- **Location**: Plan 02, phases 4 and 6; 01-domain-distillation.md
- **Detail**: Reading logs for a week is not practical here. The unknown-kind check only helps tabs that already have it. Two PRD citations in document 01 support less than they claim.
- **Fix**: Check all stored rows once instead of waiting a week, release phase 6 before FR-008, and correct the two citations.
- **Decision**: FIXED in the documents
