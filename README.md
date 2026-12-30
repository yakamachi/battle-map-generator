# Battle Map Generator

[![CI](https://github.com/yakamachi/battle-map-generator/actions/workflows/ci.yml/badge.svg)](https://github.com/yakamachi/battle-map-generator/actions/workflows/ci.yml)

Generates grid-aligned battle maps for D&D. Choose the number of rooms and the type of encounter, get a map, and download a PNG ready for Roll20.

**Try it: [battle-map-generator.azurewebsites.net](https://battle-map-generator.azurewebsites.net/)** (free account needed; the first load can be slow because the app sleeps when idle)

![A generated boss fight map with six rooms and a large arena](web/visual/__screenshots__/desktop-dark/ready-boss.png)

## Why

Preparing a map before every session takes time a Dungeon Master often doesn't have. AI image generators make nice pictures, but without a usable grid. Drawing tools give full freedom, but you start from an empty canvas. This app sits in between: describe the encounter and get a playable map.

## Features

- **Map generator:** 2 to 12 rooms, for a skirmish or a boss fight with a Large, Huge or Gargantuan arena.
- **PNG download:** 140 px per square, always aligned to the grid.
- **Repeatable maps:** the same seed and settings always give the same layout.
- **My maps:** save a map under your own title, then open, rename or delete it. Each account sees only its own maps.

![The list of saved maps](web/visual/__screenshots__/desktop-dark/library-list.png)

## How it works

```mermaid
flowchart LR
    A[Encounter settings] --> B["api/: BSP layout algorithm"]
    B -->|"semantic grid (JSON)"| C["web/: tiles and walls on a canvas"]
    C --> D[Preview and PNG]
    B <--> E[(Accounts and saved maps)]
```

The API decides what each square **is** (floor, wall, door, boss arena). The web app decides how it **looks**. New art therefore never touches the algorithm, and the server never has to render images.

| Folder | Contents |
| --- | --- |
| `api/`, `api.Tests/` | ASP.NET Core on .NET 10, EF Core, SQL Server: accounts, map generation, saved maps |
| `web/` | React, React Router (SPA), TypeScript, Tailwind CSS: the interface and all drawing |
| `e2e/` | Playwright tests of the whole app in Chromium and Firefox |
| `fixtures/grids/` | Sample maps shared by the API and web tests |
| `reviewer/` | AI code reviewer that runs on pull requests |
| `context/` | Product, architecture and planning documents |

## Run it locally

You need the .NET 10 SDK, Node.js 24 and Docker.

```bash
# 1. Start SQL Server and create the database
npm --prefix e2e run db:up

# 2. Start the API on http://localhost:5108
dotnet run --project api

# 3. In a second terminal, start the web app
cd web
npm ci
npm run dev
```

Open http://localhost:5173 and register an account.

## Tests

```bash
# API (needs Docker)
dotnet test api.Tests

# Web: map drawing and API client, in Chromium and Firefox
cd web
npx playwright install chromium firefox   # once
npm test

# End to end, from the repository root (stop the local API first)
cd e2e
npm ci
npm run db:up
npm run build:app
npm test
```

Every pull request to `main` runs these tests, plus screenshot comparisons and a check for vulnerable dependencies. Merging to `main` deploys to Azure App Service.

## Built with AI

I built this project during the [10xDevs](https://10xdevs.pl) course, working with Claude Code from the first idea to deployment. The process is in the repository:

- [Product requirements](context/foundation/prd.md), [roadmap](context/foundation/roadmap.md), [infrastructure](context/foundation/infrastructure.md) and [test plan](context/foundation/test-plan.md) (partly in Polish)
- [Plans and reviews of finished changes](context/archive/)
- [Rules for AI agents](AGENTS.md)
- [The AI code reviewer](reviewer/README.md) and [how its model was chosen](reviewer/eval/RESULTS.md)

## Credits

Map tiles: [Scribble Dungeons](https://kenney.nl/assets/scribble-dungeons) by Kenney (CC0).
