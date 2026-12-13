# Roadmap

Phases are delivered in order. A phase is done only when its exit criteria pass in CI.
Anything not yet implemented is listed as **pending**; no placeholder UI stands in for
missing mechanics.

## Repository state at planning time (2026-12-13)

- `White-GH05T/games` is empty: no commits and no branches on the remote (GitHub default
  branch is set to `main`, which does not exist yet).
- Local toolchain available: Node 22, pnpm 10, Docker, PostgreSQL 16, Redis 7.
- Current stable versions to target: TypeScript 7.0, React 19.3, Vite 8, Babylon.js 9,
  Tailwind 4, Zustand 5, zod 4, NestJS 12, Colyseus 0.18 (`@colyseus/sdk` client),
  Prisma 7.10 (8.0 is still RC), Vitest 5, Playwright 1.66. Re-verify when installing.

---

## Phase overview

| # | Phase | Key deliverables | Exit criteria |
|---|---|---|---|
| 1 | **Foundation** | Monorepo, tooling, CI, web shell with Babylon iso camera, sim skeleton in a Worker, API + DB skeleton, Colyseus skeleton | See Phase 1 below |
| 2 | 3D environment | Seeded world gen (biomes, rivers, lakes, mountains, deposits, POIs), chunked terrain, instanced trees/rocks, water, day/night lighting, minimap | Same seed ⇒ same map (tested); 256×256 map at 60 FPS budget |
| 3 | Core simulation | Calendar, resource definitions (all 14), stockpiles, capacity, production/consumption ledger, modifiers, HUD resource bar | Ledger tests; HUD shows live sim values |
| 4 | Construction | Placement with grid/collision/terrain validation, rotation, construction sites, costs, progress, upgrades, health, maintenance, demolition | Build → construct → operate loop playable |
| 5 | Survivors | Survivor entities with full attribute set, needs, professions/skills/XP, job assignment, A*/flow-field navigation, animated characters, selection/inspect panel | 100 survivors self-organize; tick budget met |
| 6 | Survival | Agriculture (crops, irrigation, growth, harvest, husbandry, storage), seasons, weather affecting sim, health/disease/medicine, wildlife threats | Settlement can starve or thrive depending on choices |
| 7 | Exploration | Fog of war, scouting, expeditions consuming supplies with risk outcomes, discoveries, territory expansion | Expedition loop playable and tested |
| 8 | Combat | Wildlife, bandits, factions, raids, walls/towers/guards/patrols, weapons, stat-based tactical resolution | Raids resolved purely by mechanics; balance tests |
| 9 | Progression | Auth (JWT, guest), research tree (4 ages), difficulty, save/load (local + cloud), autosave, migrations, achievements, campaign goals | Save round-trip and migration tests; full Age 1→4 path reachable |
| 10 | Multiplayer | Colyseus co-op rooms, lobby, invitations, roles/permissions, authoritative sim, delta sync, reconnection | 4-player co-op session over network; reconnection test |
| 11 | Advanced MP | Competitive worlds, territories, trading, alliances, diplomacy, configurable PvP | Competitive session playable end to end |
| 12 | Polish & ship | Art pass, audio, animation, performance tuning, accessibility, full e2e suite, Vercel + backend deployment | Production deployment live |

---

## Phase 1 — Foundation (detailed plan)

Goal: a working, tested skeleton in which every architectural seam exists and is exercised
end to end — browser ↔ worker simulation, browser ↔ API, browser ↔ Colyseus — so later
phases only add gameplay, never rewire the foundation.

### 1.1 Workspace and tooling
- `package.json` (root scripts: `dev`, `build`, `typecheck`, `lint`, `test`, `test:e2e`,
  `format`), `pnpm-workspace.yaml`, `.npmrc`, `.nvmrc`, `engines`.
- `packages/config`: `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`), ESLint flat
  config (typescript-eslint, import boundaries so `simulation` cannot import DOM/Node/Babylon),
  Prettier, shared Vitest preset.
- `.gitignore`, `.editorconfig`, `.env.example` (per app, no secrets), `docker-compose.yml`
  (PostgreSQL 16, Redis 7).

### 1.2 `packages/shared`
- Branded ID types, `Result<T, E>`, zod helpers.
- Protocol types: `Command` union (initial: `SetSpeed`, `Pause`, `Resume`), `SimEvent`,
  `Delta`, `Snapshot` envelopes with protocol version.

### 1.3 `packages/game-data`
- zod schemas for resources, difficulty and simulation timing; the 14 resource definitions;
  three difficulty presets (Easy / Normal / Hard) as multiplier sets.
- Validation test suite (schemas + cross-references). Building/tech schemas arrive in
  Phases 4 and 9.

### 1.4 `packages/simulation`
- Seeded PRNG (sfc32) with named forkable streams; seeded noise utility.
- `Simulation` class: fixed-tick loop, command queue with validation and rejection events,
  system pipeline registration, calendar system (time of day, day, season — real, not mocked).
- `SimulationHost` interface; `InlineHost` and `LocalWorkerHost` (worker entry + message protocol).
- `stateHash()` and a determinism test (same seed + commands ⇒ same hash).

### 1.5 `apps/web`
- Vite + React + TypeScript + Tailwind 4 + Zustand.
- Screen flow: Main menu → New game (seed, difficulty) → World loading → Game; Settings
  (graphics quality, camera sensitivity, persisted). Multiplayer/Profile/Saves entries shown
  as disabled with "Pending — Phase N" labels rather than fake screens.
- Babylon bootstrap: WebGPU with WebGL2 fallback, resize/DPR handling, dispose on unmount.
- Isometric camera controller: pan (WASD / arrows / edge / right-drag), smooth zoom, Q/E
  90° rotation snaps, map-bound clamping. A debug ground grid is used until Phase 2
  terrain replaces it (labelled as dev scaffolding).
- GameClient wiring: `LocalWorkerHost` → view model → throttled `hudStore`; HUD top bar
  shows the live simulation clock/season and speed controls (pause, 1×, 2×, 4×).

### 1.6 `apps/api` and `packages/db`
- NestJS app: zod-validated config, `/health` (process + DB check), Prisma module,
  global validation, helmet, CORS allowlist, structured logging.
- Prisma schema with the initial `User` model and first migration (auth logic is Phase 9).
- Integration test harness against a real PostgreSQL.

### 1.7 `apps/game-server`
- Colyseus 0.18 server with `/health` and a `SimSmokeRoom` that runs the shared simulation
  clock server-side and broadcasts calendar deltas — proving the simulation package runs
  unchanged in Node. `@colyseus/testing` test.

### 1.8 Tests and CI
- Vitest in all packages; Playwright smoke: menu → new game → canvas rendered → clock advances.
- GitHub Actions: install (pnpm cache), typecheck, lint, unit tests, API integration
  (Postgres service), build, Playwright smoke.

### 1.9 Documentation
- `README.md` (setup, scripts, ports), `CONTRIBUTING.md` (branch/commit conventions),
  this roadmap and `ARCHITECTURE.md` kept current.

### Phase 1 exit criteria
- `pnpm install && pnpm typecheck && pnpm lint && pnpm test && pnpm build` pass from a clean clone.
- `pnpm dev` starts web, API and game-server; the browser shows the menu, starts a seeded
  game, renders the Babylon scene with a working iso camera, and the HUD clock advances
  from the worker simulation; pause/speed work.
- Determinism test passes; `simulation` lint boundary blocks DOM/Node/Babylon imports.
- CI is green.

Suggested commit units (one logical commit each): workspace/tooling → shared + game-data →
simulation core → web shell + camera → worker host + HUD → api + db → game-server →
tests/CI → docs.

---

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| TypeScript 7 (native compiler) and NestJS decorator metadata | API may not compile | Verify in Phase 1; fall back to Nest's SWC builder or pin TS 5.9 for `apps/api` only |
| Babylon bundle size | Slow first load | Subpath imports, lazy game route, measure in CI |
| Colyseus sync of a large world | Bandwidth/CPU | Custom deltas + interest management; Phase 10 spike before committing |
| Floating-point differences across JS engines | Replays diverge | Server is authoritative in MP; integer economy; avoid transcendental math in state-affecting logic |
| Pathfinding at scale | Tick budget blown | Staggered AI, flow fields, budgets, hierarchical pathing |
| 3D art volume | Visual quality / licensing | Procedural stylized geometry first; only original or CC0 assets, sources recorded |
| Scope (12 phases) | Unfinished systems | Strict phase exit criteria; pending features labelled, never faked |
| Prisma 8 still RC | Breaking changes | Pin Prisma 7.x |

## Branching

Per the project owner's git rules, branches are not created automatically. Work proceeds
on the current branch unless a new one is requested; requested branches follow
`feature/…`, `bugfix/…`, `hotfix/…`, `refactor/…`, `update/…` naming.
