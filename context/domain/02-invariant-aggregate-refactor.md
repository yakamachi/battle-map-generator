---
title: "Refactor plan: a battle map that is always whole"
created: 2026-12-29
type: refactor-plan
---

# A battle map that is always whole

A plan only; no code was changed. Code read at `83e6bdb`. Rule numbers come from `01-domain-distillation.md`.

## 1. Choosing the rule

| Rule | Central to the product | Places that know it | Enforced today |
| --- | --- | --- | --- |
| **I1 + I2: the map is whole and has the chosen rooms** | Highest: "the only thing without which the map is useless" (`prd.md:72-74`) | Generator, codec, load path, renderer, tests | When generating; not when loading |
| I3: the arena is clearly larger | High | Generator, tests | Weaker than the PRD |
| I5: boss size only on a boss fight | Medium | Request, generator, form, button state, labels | At the edges |
| I7: only the owner sees a map | Medium | Four queries in one file | Yes |
| I8: at most 100 maps | Low | One check, one label | Approximately |

**Choice: I1 with I2.** I3 is enforced less faithfully, but it needs a product decision before code. I5 belongs to the same aggregate and is included.

**Honest size of the problem:** no broken map is known. The gain is one owner for the rule before loops and terrain (FR-007, FR-008) change it.

## 2. Where the rule lives today

| Place | What it does | Gap |
| --- | --- | --- |
| `api/Maps/BspGenerator.cs:7-14` | Keeps the rule by construction | Nothing outside the generator can ask "is this map valid?" |
| `api/Maps/MapModels.cs:48` | `GeneratedMap` is a public record | Any code can build an invalid one |
| `api/Maps/MapModels.cs:45` | `MapParameters` is a public record | Allows a skirmish with a boss size, or 99 rooms |
| `api/Maps/GridCodec.cs:29-52`, `:75-102` | Checks lengths, defined kinds, values up to 60 | A room can lie outside its own map |
| `api/Maps/SavedMapEndpoints.cs:224-231` | Rebuilds a map from a row | Never compares cells, rooms and parameters |
| `api.Tests/MapGeneratorTests.cs:163-301` | The only full statement of the rule | Lives in tests, so it protects generated maps only |
| `web/app/map/tileset.ts:56-58`, `:75` | Draws walkable kinds, skips the rest | An unknown kind is drawn as solid rock, without an error |

The last row matters for FR-008. A browser tab left open during a deploy would receive new terrain kinds and silently draw walls in their place. This follows from reading the code; it was not run.

The boss-size rule (I5) is repeated at `MapModels.cs:72` and `:85`, `BspGenerator.cs:35` and `:90`, `web/app/routes/home.tsx:150`, `web/app/lib/generate-button.ts:29` and `web/app/lib/map-labels.ts:19`. The three in `web/` shape the form and labels, so they stay.

## 3. Design

`BattleMap` is the aggregate root and, once phase 5 lands, the only way to get a map. `GeneratedMap` stays as the JSON shape, so the API contract does not change.

```csharp
// A skirmish with a boss size, or a boss fight without one, cannot be written.
public abstract record Encounter
{
    private Encounter() { }     // no other kinds can be added from outside

    public sealed record Skirmish : Encounter;
    public sealed record BossFight(BossSize Size) : Encounter;   // refuses an undefined size
}

public sealed class BattleMap
{
    private BattleMap(...) { }

    public static BattleMap Generate(uint seed, int roomCount, Encounter encounter);

    // Copies the arrays, so a checked map cannot change afterwards.
    // Throws InvalidBattleMapException, naming the broken rule.
    public static BattleMap Restore(uint seed, int roomCount, Encounter encounter,
        int width, int height, CellKind[] cells, Room[] rooms);

    public GeneratedMap ToContract();
}
```

Both paths end in one check:

```text
EnsureWhole:
  the size is within the cap, and cells = width × height
  the number of rooms = the chosen room count
  every room lies inside the map's edge, and rooms do not overlap
  room squares have the room's kind; no floor exists outside a room
  a boss fight has exactly one arena; a skirmish has none
  every walkable square is enclosed and reachable from every other
  every room has a door; every door joins two walkable squares between two walls
```

### Which rules apply to old maps

| True for every map saved so far, checked on load | True only for new maps, checked by tests |
| --- | --- |
| Everything in `EnsureWhole` | Size table, arena minimum and margin, one-square corridors |

This split is the main design decision. If the arena margin is tightened later, maps saved earlier must still open, as US-02 promises (`prd.md:102`).

Planned features will change the left column too:

- **FR-008, terrain:** a chasm inside a room breaks "room squares have the room's kind", and "enclosed" needs new wording.
- **FR-007, loops:** a walled-up door on a loop may leave everything reachable, so reachability alone would no longer notice it.

### Saving and errors

- A map is saved as one row in one `SaveChangesAsync` call, so it is already atomic.
- Loading and saving go through the library port in `03-anti-corruption-layer.md`.
- A broken stored map is a server error for that map only, as today for unreadable bytes. It is reported, never repaired or half-drawn. The list still works, because it does not read grids.
- Endpoints stay thin: read the request, call the aggregate, map the result.

## 4. Before and after

| Place | Before | After |
| --- | --- | --- |
| `BspGenerator` | Called by two endpoints | Called by `BattleMap.Generate`; stays public, because five test files use it directly |
| `GenerateMapRequest.ToParameters` | Fills in and drops the boss size | Produces an `Encounter` |
| `ToSavedMap` | Builds a map without checking it | Calls `BattleMap.Restore` |
| `GridCodec` | Format checks | Unchanged; still only the format |
| Test helpers | The only full rule | Kept as an independent check of `EnsureWhole` |
| `tileset.ts` | Unknown kind becomes rock | Unknown kind throws; the existing "could not draw the map" message appears |

## 5. Smaller first step (recommended)

An independent review (`reviews/plan-review.md`) found a cheaper route to most of the value: one function, `EnsureWhole(GeneratedMap)`, called when a map is loaded and by the test sweep. It needs no new types.

**Recommendation:** build that first. Move to the full aggregate when loops or terrain (FR-007, FR-008) are planned, because then the rules change and need one owner.

## 6. Phases of the full design

Each phase is one commit that can be reverted.

| Phase | Work | Automatic check | Manual check |
| --- | --- | --- | --- |
| 1 | Tests that record how damaged maps load today | New tests pass on unchanged code | None |
| 2 | Add `Encounter`; convert **requests only** | Fixtures and OpenAPI file unchanged | Generate a skirmish and a boss fight |
| 3 | Add `BattleMap`; `Generate` checks its result | Full sweep passes; run time compared with before | None |
| 4 | **Report only:** load maps as today, run the check beside it, report a failure to Sentry | A damaged map is reported and still opens | Run the check once over all stored maps |
| 5 | Load through `BattleMap.Restore`; remove the old path | A damaged map gets an error; the list still works | Open some of the oldest saved maps |
| 6 | `web/` refuses unknown cell kinds and asks the user to reload | Render baselines unchanged | None |

- All phases go test-first.
- Until phase 5, loading does not go through the aggregate, so it is not yet the only way to get a map.
- Phase 6 must be released before FR-008, because it only helps tabs that already have it.

### Cases

- **Accepted:** every map from the sweep; every fixture; a saved map reopened.
- **Refused:** a walled-up door; a room outside the map; two arenas; no arena in a boss fight; swapped width and height; an empty grid; a missing room.
- **Cannot be written:** a skirmish with a boss size; a boss fight without one.

### What else changes

- **Rename:** after phase 5 a damaged map cannot be renamed, only deleted, because Rename loads it first.
- **Tests:** `AssertServerErrorAsync` in `SavedMapEndpointTests` accepts only `InvalidDataException` and must also accept the new one.
- **Other code:** `MapEndpoints.cs:67-77` calls the generator. The list (`SavedMapEndpoints.cs:83`) keeps using `MapParameters`, so one bad row cannot break it.
- **Documentation:** `api/AGENTS.md` describes the current shape and gains the names `BattleMap`, `Encounter` and `InvalidBattleMapException`.

## 7. Not doing

- No change to layouts: the same seed must give the same map.
- No arena margin; that waits for the owner's answer on I3.
- No repair of damaged maps, and no database migration.

**Before building:** this is a lesson document without a `## Progress` section. Run `/10x-plan` first; `/10x-implement` cannot read it.
