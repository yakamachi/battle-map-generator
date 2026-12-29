# Glossary for agents

Reasons and evidence: `01-domain-distillation.md`.

| Term | Meaning | Name in code | Do not call it |
| --- | --- | --- | --- |
| Battle map | A finished layout on a grid | `GeneratedMap` | image, picture |
| Square | One grid unit | cell | tile |
| Cell kind | What a square is | `CellKind` | sprite, tile type |
| Tile | A picture in the atlas (`web/` only) | `Piece` | cell |
| Room | A rectangular floor area; the arena is one too | `Room` | leaf |
| Corridor | One-square-wide path between doors | `CellKind.Corridor` | hallway |
| Encounter | What the map is for | `EncounterType` | map type |
| Skirmish | An ordinary fight, no boss size | `EncounterType.Skirmish` | normal, default |
| Boss fight | A fight with a boss size and an arena | `EncounterType.Boss` | boss map |
| Boss size | Large, Huge or Gargantuan | `BossSize` | map size, S/M/L |
| Boss arena | The boss's room, counted in the room total | `RoomKind.BossArena` | extra room |
| Seed | Picks one layout for given parameters | `Seed` | map id |
| Regenerate | Same parameters, new seed | `reroll` | refresh, edit |
| Saved map | A titled map in an account's library | `SavedMap` | generated map |
| Library | One account's saved maps | "My maps" in the UI | gallery, campaign |
| Account | A signed-in user who owns maps | `OwnerId` | DM, player |
