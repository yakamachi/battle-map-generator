---
title: "Refactor plan: keep Entity Framework out of the map endpoints"
created: 2026-12-29
type: refactor-plan
---

# Keep Entity Framework out of the map endpoints

A plan only; no code was changed. Code read at `83e6bdb`.

## 1. Candidates

Counted in source files with `git grep`, without tests and migrations.

| Dependency | Files that know it | Areas | Cost of replacing it | Declared replaceable? |
| --- | --- | --- | --- | --- |
| **EF Core** | `api/Program.cs`, `api/Data/AppDbContext.cs`, `api/Maps/SavedMapEndpoints.cs` | Startup, storage, HTTP | High | No |
| Sentry | `api/Program.cs`, `web/app/api/client.ts`, `web/app/root.tsx` | API startup, web client, web root | Low | **Yes**, `client.ts:64-66` |
| ASP.NET Core Identity | `Program.cs`, `AppDbContext.cs`, `AuthEndpoints.cs`, `SessionCookieGate.cs` | Startup, storage, auth | High | No |
| `openapi-fetch` | `web/app/api/client.ts` | One | Low | Already isolated |
| `radix-ui` | `web/app/components/ui/dialog.tsx` | One | Low | Already isolated |

**Choice: EF Core.** It is the only one that reaches into a supporting part of the domain. Identity is a generic area where a wrapper would add code and little else.

**Sentry is the clearest gap between intention and code.** The comment at `client.ts:64-66` calls `reportError` the "single choke point" and says a real tracker "only means changing this function's body". `root.tsx:80` calls Sentry directly. That is a small separate fix: move `Sentry.init` and the capture call into one `web/app/lib/error-tracker.ts`.

## 2. Diagnosis

`SavedMapEndpoints.cs` does four jobs: HTTP, library rules, queries and row mapping.

| Leak | Evidence |
| --- | --- |
| Handlers take the database context | `:74`, `:90`, `:103`, `:164`, `:208` |
| "Only the owner" is written by hand in each query | `:79`, `:95`, `:185`, `:212`; the cap count is at `:132` |
| An EF exception is translated to 404 in the handler | `:200` |
| Row to map, and map to row | `:139-154`, `:224-231` |
| Two classes named `SavedMap`, so the file needs an alias | `:8` |

What is already good: no EF type reaches the JSON contract or the browser, and `Data/SavedMap.cs` has no EF attributes.

No document asks for a replaceable database. The benefit is a single place for the ownership rule and testable library rules, **not** a planned database change.

## 3. Design

The port speaks the domain's language and lives in `api/Maps/`:

```csharp
public interface IMapLibrary
{
    Task<IReadOnlyList<SavedMapSummary>> ListAsync(string owner, CancellationToken ct);
    Task<SavedMap?> FindAsync(string owner, Guid id, CancellationToken ct);
    Task<SaveResult> SaveAsync(string owner, string title, BattleMap map, CancellationToken ct);
    Task<SavedMap?> RenameAsync(string owner, Guid id, string title, CancellationToken ct);
    Task<bool> DeleteAsync(string owner, Guid id, CancellationToken ct);
}

public abstract record SaveResult
{
    public sealed record Saved(SavedMap Map) : SaveResult;
    public sealed record LibraryFull : SaveResult;
}
```

- `owner` is required by every method, so a query without an owner cannot be requested.
- "Missing" and "someone else's" are both `null` or `false`. The caller cannot tell them apart, so it cannot leak the difference.

The adapter, `api/Data/EfMapLibrary.cs`, is the only class that knows the queries:

```csharp
internal sealed class EfMapLibrary(AppDbContext db, TimeProvider time) : IMapLibrary
{
    // The single place where the ownership rule is written.
    private IQueryable<SavedMapRow> OwnedBy(string owner) => db.SavedMaps.Where(m => m.OwnerId == owner);
}
```

It also holds the row mapping, calling `GridCodec` and `BattleMap.Restore`.

### Library behaviour to keep inside the adapter

Checked in the EF Core documentation (current version; it does not say which release it describes):

- **Rename** uses `SaveChanges`. An update that matches no row raises `DbUpdateConcurrencyException`. The adapter turns it into `null`.
- **Delete** uses `ExecuteDelete`, which does not raise that exception but returns the number of rows. The adapter turns zero into `false`.

## 4. Proof of isolation

Files naming `EntityFrameworkCore`, without tests:

| File | Today | After |
| --- | --- | --- |
| `api/Maps/SavedMapEndpoints.cs` | Yes | **No** |
| `api/Data/AppDbContext.cs` | Yes | Yes |
| `api/Data/EfMapLibrary.cs` | n/a | Yes |
| `api/Program.cs` | Yes | No, after phase 3 |
| `api/Migrations/*` | Yes | Yes |

**Success check**, both parts:

- `git grep -l EntityFrameworkCore -- 'api/*.cs'` lists only files in `api/Data/` and `api/Migrations/`.
- `git grep -l AppDbContext -- 'api/Maps/*.cs'` lists nothing. Two comments that name it need rewording (`MapEndpoints.cs:23`, `SavedMapEndpoints.cs:16`).

`Program.cs` may keep three calls that name the context: Identity's store, the key storage and the health check.

**Limit of the proof:** replacing the storage of saved maps would touch only the adapter. Replacing EF Core completely would not, because Identity and the encryption keys use it too (`AppDbContext.cs:14`, `Program.cs:123`, `:164`).

| Handler | Before | After |
| --- | --- | --- |
| Get | Query with owner filter, then mapping | `FindAsync`, then 200 or 404 |
| Save | Count, generate, build a row, save | `BattleMap.Generate`, `SaveAsync`, then 201 or 400 |
| Rename | Load, change, decode, save, catch | `RenameAsync`, then 200 or 404 |
| Delete | Filtered delete, compare with zero | `DeleteAsync`, then 204 or 404 |

`web/` is not affected: it already receives finished data through the OpenAPI contract.

## 5. Phases

**Smaller first step (owner's proposal, recommended):** an Entity Framework global query filter on `SavedMap`, defined once in `AppDbContext`. Every LINQ query on saved maps then returns only the signed-in user's maps, and the five hand-written filters go away. This replaces the `OwnedBy` helper that the review suggested. It has not been built or tested. Points to settle in `/10x-plan`:

- **Read the user when a query runs, not in the constructor.** Checking the login can create the context before the request has a user.
- **No user means no maps**, never all maps.
- **Saving still sets `OwnerId`**, because the filter covers queries only.
- **Tests that read the table directly** have no signed-in user and need `IgnoreQueryFilters()`.
- **The filter can be bypassed** with `IgnoreQueryFilters()` or raw SQL, so the ownership tests stay.

Build the port only if isolation or testing with a fake library is wanted for its own sake.

Phases of the full design:

| Phase | Work | Automatic check | Manual check |
| --- | --- | --- | --- |
| 0 | Two missing tests: the list never reads grid columns; a delete during a rename gives 404 | They pass on unchanged code and fail when each rule is broken | None |
| 1 | Add the port and adapter; move List, Get and Delete | `SavedMapEndpointTests` pass unedited | Open and delete a map |
| 2 | Move Save and Rename, with the cap and the exception | Same tests pass unedited; OpenAPI file unchanged | Save and rename a map |
| 3 | Move database setup from `Program.cs` into `api/Data/` | The success check above; startup tests pass with no database | None |

Rules that must survive: an anonymous request never reaches the database, and Rename decodes the map before saving (`SavedMapEndpoints.cs:193-195`).

**Order:** after phase 5 of `02-invariant-aggregate-refactor.md`. The adapter calls `BattleMap.Restore`, and starting earlier would switch its check on too soon.

### What else changes

- **Save order:** today the 100-map cap is checked before the map is generated. The port reverses that, so a full library costs one extra generation, measured at about 0.1 ms. Accepted.
- **Registration:** `IMapLibrary` is registered per request, like the context.
- **Constants:** `MaxSavedMapsPerAccount` and `CapMessage` stay on `SavedMapEndpoints`, because tests use them.
- **Title:** the endpoint keeps trimming and checking it.
- **Two `SavedMap` classes:** the alias moves into the adapter; it does not disappear.
- **Documentation:** `api/AGENTS.md` describes the current shape and must be updated.

## 6. Not doing

- Not ready for `/10x-implement`: this lesson document has no `## Progress` section, so run `/10x-plan` first.
- No wrapper around Identity.
- No generic repository; one port for one library.
- No change to the approximate 100-map cap. If the owner wants it exact, the adapter is the place.
