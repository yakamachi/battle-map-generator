---
title: Domain distillation of Battle Map Generator
created: 2026-12-29
type: domain-distillation
---

# Domain distillation

Code read at `83e6bdb`. Sources: `context/foundation/prd.md` (v3, Polish), `shape-notes.md`, archived change folders, and the code in `api/` and `web/app/`. Nothing in the code was changed.

Labels: **evidence** (seen in a file or a run), **inference**, **unknown**.

## Summary

- The core of the product is one promise: describe an encounter, get a playable map that fits the grid.
- The generator keeps that promise by how it is built, and a test sweep checks it. Nothing states it as a rule of the map itself, so a map rebuilt from storage is not checked for it.
- The largest gap between document and code is the boss arena. The PRD says "clearly larger" than the other rooms; the code only requires one square more.
- Account isolation, title rules and "store the grid, not the seed" match the documents.

## 1. Ubiquitous language

| Term | Meaning | Source | In code |
| --- | --- | --- | --- |
| Battle map (mapa bitewna) | A finished layout of rooms and corridors on a grid | `prd.md:174`, `:184-186` | `GeneratedMap`, `api/Maps/MapModels.cs:48` |
| Square (kratka) | One grid unit, drawn at 140 px | `prd.md:217-219` | Cell: `MapModels.cs:47`; pixels: `web/app/map/tileset.ts:5` |
| Cell kind | What a square is, never how it looks | `AGENTS.md`, "Ownership split" | `CellKind`, `MapModels.cs:10-19` |
| Room (pokój) | A rectangular floor area; in code it also has walls and at least one door | `prd.md:178` (count only) | `Room`, `MapModels.cs:42` |
| Corridor (korytarz) | A path between rooms; in code one square wide, between doors | `prd.md:134` | `CellKind.Corridor`, `BspGenerator.CarvePath`, `api/Maps/BspGenerator.cs:325` |
| Encounter (starcie) | What the map is for: a skirmish or a boss fight | `prd.md:176-178` | `EncounterType`, `MapModels.cs:21-25` |
| Boss size | Large, Huge or Gargantuan; sets the smallest arena | `prd.md:181-182` | `BossSize`, `MapModels.cs:27-32`; `MinArenaSide`, `:118` |
| Boss arena (arena bossa) | The one marked room for the boss | `prd.md:179-181` | `RoomKind.BossArena`, `CellKind.BossArena` |
| Seed | The number that picks one layout for given parameters | `prd.md:89`, `:102` | `GeneratedMap.Seed`; `Prng`, `api/Maps/Prng.cs:6` |
| Regenerate (wygenerować ponownie) | Same parameters, new seed | `prd.md:143` | `"reroll"`, `web/app/lib/generate-button.ts:30` |
| Library (biblioteka) | One account's saved maps | `prd.md:157` | No type. Routes in `SavedMapEndpoints.cs`, "My maps" in `web/app/routes/maps.tsx` |
| Saved map | A titled map kept in the library | `prd.md:93-111` | `SavedMap`, twice: `api/Data/SavedMap.cs:9` (row), `api/Maps/SavedMapModels.cs:12` (response) |
| Account (konto) | A signed-in user; owns maps | `prd.md:192-194` | `IdentityUser`, `OwnerId` |
| Dungeon Master (DM) | The person the product is for | `prd.md:40` | **Not in code** as a concept |
| Roll20 | Where the PNG is used | `prd.md:42`, `:211` | **Not in code** |
| Campaign, session | Future grouping of maps | `prd.md:208` (non-goal) | **Not in code**, as intended |

Searched for the missing terms: `roll20`, `dungeon master`, `DM`, `campaign`, case-insensitive, in `api/`, `web/app/`, `e2e/` and `fixtures/`. The only hits are `dm@…` test emails and one test comment (`web/app/map/tileset.test.ts:185`).

### Words with two meanings

| Word | Meaning A | Meaning B | Likely boundary |
| --- | --- | --- | --- |
| Map | A layout just generated | A titled item someone owns | Generation / library |
| Generate | The DM asks for a new map (rate-limited) | The algorithm runs, which Save also does | Product / engine |
| Size | Boss size | Map size in squares; before 2026-09-30 also S/M/L | Encounter / layout |
| Tile (kafel) | PRD: a piece of the map that must not be shifted or cut | `web/`: a picture in the atlas | Layout / drawing |

## 2. Subdomains

| Area | Class | Why |
| --- | --- | --- |
| Map generation and the validity of a map | **Core** | "the only thing without which the map is useless" (`prd.md:72-74`) and the insight in `prd.md:34-36` |
| Encounter parameters and the arena | **Core** | They turn an intention into a layout (`prd.md:28-31`) |
| Drawing and PNG export | **Core-adjacent** | The result must match the preview (`prd.md:91`); the art can change freely |
| Map library | Supporting | A secondary success criterion (`prd.md:61-63`), added to meet a certification requirement (`:64-68`) |
| Generation limits | Supporting | Protects the free hosting plan (`prd.md:197-199`) |
| Accounts and sign-in | Generic | ASP.NET Core Identity |
| Error tracking, health checks | Generic | Off-the-shelf tools |

## 3. Aggregate candidates and invariants

| # | Candidate | Rule | Source | Status in code |
| --- | --- | --- | --- | --- |
| I1 | Battle map | The map is whole: inside the grid, rooms and cells agree, everything reachable | `prd.md:72-74`, `:184-186` | **Partly enforced.** True for generated maps (`BspGenerator.cs:7-14`, swept in `api.Tests/MapGeneratorTests.cs:36`). Not checked when a map is rebuilt from storage |
| I2 | Battle map | Exactly the chosen number of rooms | `prd.md:178` | Enforced when generating (`BspGenerator.cs:154`); not when loading |
| I3 | Battle map | The arena is clearly larger than every other room | `prd.md:180` | **Weaker than the document**: larger by one square is enough (`BspGenerator.cs:78`) |
| I4 | Battle map | The arena is at least 8×8, 10×10 or 12×12 | `prd.md:181-182` | Enforced (`MapModels.cs:118`, `BspGenerator.cs:76`) |
| I5 | Encounter | A boss fight has a boss size; a skirmish has none | `prd.md:128` | Enforced at the edges, in several places; `MapParameters` itself allows both wrong forms (`MapModels.cs:45`) |
| I6 | Saved map | Reopening gives the layout and seed that were saved | `prd.md:102-103` | Enforced: the grid is stored (`SavedMapEndpoints.cs:150-151`) |
| I7 | Library | Only the owner can see or change a map; others get "not found" | `prd.md:107-108` | Enforced in every query (`SavedMapEndpoints.cs:79`, `:95`, `:185`, `:212`) and tested |
| I8 | Library | At most 100 maps | `prd.md:109`, `:157` | Declared; two saves at once can reach 101 (`SavedMapEndpoints.cs:130-131`) |
| I9 | Library | Title is 1–80 visible characters | `prd.md:104-106` | Enforced (`SavedMapModels.cs:46-55`) |
| P1 | Policy | Every account has a generation limit | `prd.md:197-199` | Enforced for Generate; Save runs the generator outside it (`SavedMapEndpoints.cs:18-19`) |

### Two runs behind I1 and I3

A throwaway program outside the repo compiled the real generator and codec files. It ran on .NET 11 because .NET 10 was not installed; two committed fixture grids came out identical, so the results apply to this code.

**I3, arena size.** 1,000 seeds for each room count from 2 to 12, so 11,000 maps per boss size:

| Boss | Another room is at least 80% of the arena | At least 90% |
| --- | --- | --- |
| Large | 28.3% | 12.5% |
| Huge | 4.5% | 2.2% |
| Gargantuan | 1.2% | 0.7% |

Worst case, easy to check in the app's API: 10 rooms, Large boss, seed 93. The arena is 8×8 = 64 squares and another room is 7×9 = 63.

**I1, loading.** `GridCodec` accepted each of these: a grid of only empty cells, width and height swapped, no rooms, a room outside the map, two arenas. A valid map with one door replaced by a wall also decoded without an error. It does refuse wrong lengths and undefined kinds. **No stored map is known to be damaged**: only the generator's output is ever saved.

## 4. Model versus code

| # | Document says | Code does | Evidence | Fix |
| --- | --- | --- | --- | --- |
| D1 | The arena is "wyraźnie większy" (clearly larger) | Any other room may be one square smaller | `prd.md:180`; `BspGenerator.cs:78`; table above | **Owner decides.** "Larger in area" was chosen on 2026-10-05 (`context/archive/2026-10-05-testing-invariant-boss-sweep/plan-brief.md:22`), before these numbers existed |
| D2 | A map is always consistent | Loading checks the format, not the map | `prd.md:72-74`; `GridCodec.cs:29-52`, `:75-102` | Code (see `02-invariant-aggregate-refactor.md`) |
| D3 | A boss fight "dodaje" (adds) an arena room | The arena is one of the chosen rooms | `prd.md:179-180`; `BspGenerator.cs:75` | Document. Decided on 2026-09-30: `context/archive/2026-09-30-encounter-parameters/research.md:155` |
| D4 | The rule takes encounter parameters "i rozmiaru" (and size) | There is no size input | `prd.md:174`; `MapModels.cs:54-61` | Document. Size was replaced by room count: `prd.md:132-133` |
| D5 | Every account's generation limit protects the plan | Save runs the generator without using the limit | `prd.md:197-199`; `infrastructure.md:172` | Document. The risk was accepted on 2026-10-17 |
| D6 | At most 100 maps | 101 is possible | `prd.md:109`; `SavedMapEndpoints.cs:130-131` | **Owner decides**: reword the PRD or enforce it. Low value |
| D7 | The preview is a PNG | The preview is a canvas; a PNG exists only on download | `prd.md:138`; `web/app/map/download.ts:11` | Document. The user sees the same picture |

## 5. Ranking

| Rank | Item | Why here | Done when |
| --- | --- | --- | --- |
| 1 | I1 and I2: a map is always whole | Most central rule, and no single place owns it. Planned loops and terrain (FR-007, FR-008) will change it | A test that walls up a door in a stored map gets an error instead of the map |
| 2 | I3: arena clearly larger | Central and visible to the DM, but needs a product decision first | The sweep asserts the agreed margin for every boss size and passes |
| 3 | I5: boss size only on a boss fight | Simple, repeated in several places | A skirmish with a boss size cannot be constructed |
| 4 | D3, D4, D5, D7: PRD wording | Cheap | The PRD no longer contains "dodaje jeden pokój-arenę" or "starcia i rozmiaru" |
| 5 | I8: the 100-map cap | Low harm, already accepted | The PRD says the cap is approximate, or a parallel-save test never exceeds 100 |

**#1 is the battle map's own validity.** The risk today is low, because only the generator writes maps. It grows when the rules change while old maps stay in the database.

## Questions

- **Product owner:** should "clearly larger" be a number? For example, no other room above 75% of the arena. That would change 34% of Large-boss maps from the sample.
- **Product owner:** is a cap of "about 100" acceptable?
- **A DM using Roll20:** does the largest PNG (7560×4200 px) upload without trouble? No document records a check.

## Limits

- The language was read by one agent; no other DM was asked.
- The table covers seeds 1–1000 only.
- The live database was not inspected.
