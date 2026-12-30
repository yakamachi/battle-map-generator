# Battle Map Generator

A DM toolkit that generates grid-aligned D&D battle maps. Monorepo: `api/` (ASP.NET Core, .NET 10) and `web/` (React Router SPA, TypeScript), deployed as one app on Azure App Service, plus `e2e/` (Playwright tests of the whole deployed shape: the .NET host serving the built SPA) and `reviewer/` (an AI code reviewer for diffs; not deployed).

## Context

- Product scope: `context/foundation/prd.md`. Decision history and unresolved requirements: `context/foundation/shape-notes.md`.
- Stack: `context/foundation/tech-stack.md` (combined), with per-app hand-offs in `tech-stack-api.md` and `tech-stack-web.md`.
- Deployment, hosting, database or CI work: read `context/foundation/infrastructure.md` first (platform, quotas, risk register, operational story).
- Each app (`api/`, `web/`) and the `e2e/` package has its own `AGENTS.md` with rules for that side. Read it before changing code there.

## Ownership split

- `api/` owns authentication and access enforcement, the procedural BSP **layout algorithm**, and the JSON API. It never renders or returns images.
- `web/` owns the UI and **all visual output**: choosing sprites for each cell, wall autotiling, visual variants, the on-screen preview and the PNG download.
- The contract between them is a **semantic grid**: each cell says what it *is* (for example floor, wall, door, corridor, boss arena), never which sprite to draw. It changes only when the algorithm learns a new concept; art and sprite work stays entirely in `web/`.
- Backend-generated OpenAPI is the contract source. Change the API, the client and the shared fixture grids in the same commit.

## Map generation rules

- Deterministic: the same seed and parameters give the same grid. Use the project's own small seeded PRNG, never `System.Random` or `Math.random()`.
- Any randomness in `web/` (sprite variants, decoration) is derived from the response's seed, so re-rendering the same map always looks the same.
- A seed is only stable while the algorithm is unchanged. Improving the generator is expected to change which map a seed produces; tests pin fixed-seed grids and are updated deliberately when the algorithm changes. Saved maps (the library) store the grid, as bytes, never only the seed, so they keep their layout when the algorithm changes.
- The PRD guardrail (the map is always aligned to the grid, with no shifted or cut-off tiles) is tested on both sides: grid invariants in `api/`, rendered output in `web/`.

## Testing

- `api/`: unit tests for the algorithm (grid invariants, connectivity, fixed-seed fixtures).
- Shared fixture grids live in `fixtures/grids/*.json`: the API tests pin them and the web rendering tests draw them.
- `web/`: rendering tests against the shared fixture grids.
- End to end: the root `e2e/` package, Playwright in **Chrome and Firefox** (both required by the PRD), covering login, generate, regenerate and download. It tests the app as deployed (both sides together), so it lives outside `web/` and `api/`; tests of one side stay with that side (`api.Tests/`, `web/app/**/*.test.ts`).
- `reviewer/`: `node --test reviewer/review.test.mjs reviewer/publish.test.mjs reviewer/workflows.test.mjs reviewer/eval/eval.test.mjs` tests the scripts, including those inside the two `ai-review` workflows, with a fake `claude` and a fake `gh`; the CI job `reviewer` runs all four. After changing `reviewer/prompt.md` or `reviewer/schema.json`, also run `reviewer/eval/run.sh --filter-providers '^sonnet$'` (three reviews with the pipeline's model, on the Claude plan limit). See `reviewer/README.md`.
- Tests gate merges, not deploys: `.github/workflows/ci.yml` runs them on every pull request to `main`, and its jobs are required checks. The job `dependencies` fails when a pull request adds a package with a known vulnerability of high or critical severity.
- `.github/workflows/ai-review.yml` runs the AI reviewer on every pull request to `main`: one comment, the label `ai-cr:passed` or `ai-cr:failed`, and the check `ai-review`, which is not required yet. The label `ai-cr:review` runs it again. Never add the type `labeled` to that workflow: any label could then turn a failed review green.

## Deployment

- Every change reaches `main` through a pull request, including `context/` docs and the chore commits that close or archive a change. `main` is protected: required `CI` checks, branch up to date, no direct or force pushes, admins included, no required approvals.
- `ci.yml` has no `paths`/`paths-ignore` filters on purpose: a required check that never reports would block docs-only pull requests forever.
- `.github/workflows/deploy.yml` runs on merge to `main` and does not re-run tests: build `web/`, copy `web/build/client` into the API's published `wwwroot`, publish `api/`, apply migrations, deploy with `azure/login` (OIDC) and `azure/webapps-deploy`, then smoke-test. This reverses F-01's "a failing test blocks the deploy": the test now blocks the merge instead.
- Destructive or billing actions are human-only: raising the plan tier, "continue with charges" on the Azure SQL free offer, dropping a database, rotating secrets.

## Guards

- Skills must not write to `context/archive/`. Archived changes are immutable; if a resolved target path starts with `context/archive/`, abort with: "This change is archived. Open a new change with `/10x-new` instead."
