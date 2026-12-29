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

**Success check:** `git grep -l EntityFrameworkCore -- 'api/*.cs'` lists only files in `api/Data/` and `api/Migrations/`.

**Limit of the proof:** replacing the storage of saved maps would touch only the adapter. Replacing EF Core completely would not, because Identity and the encryption keys use it too (`AppDbContext.cs:14`, `Program.cs:123`, `:164`).

| Handler | Before | After |
| --- | --- | --- |
| Get | Query with owner filter, then mapping | `FindAsync`, then 200 or 404 |
| Save | Count, generate, build a row, save | `BattleMap.Generate`, `SaveAsync`, then 201 or 400 |
| Rename | Load, change, decode, save, catch | `RenameAsync`, then 200 or 404 |
| Delete | Filtered delete, compare with zero | `DeleteAsync`, then 204 or 404 |

`web/` is not affected: it already receives finished data through the OpenAPI contract.

## 5. Phases

| Phase | Work | Automatic check | Manual check |
| --- | --- | --- | --- |
| 1 | Add the port and adapter; move List, Get and Delete | `SavedMapEndpointTests` pass unedited | Open and delete a map |
| 2 | Move Save and Rename, with the cap and the exception | Same tests pass unedited; OpenAPI file unchanged | Save and rename a map |
| 3 | Move database setup from `Program.cs` into `api/Data/` | The success check above; startup tests pass with no database | None |

Rules that must survive: an anonymous request never reaches the database, and Rename decodes the map before saving (`SavedMapEndpoints.cs:193-195`).

**Order:** after phase 3 of `02-invariant-aggregate-refactor.md`, because the port uses `BattleMap`. On its own, this change has modest value.

## 6. Not doing

- No wrapper around Identity.
- No generic repository; one port for one library.
- No change to the approximate 100-map cap. If the owner wants it exact, the adapter is the place.
