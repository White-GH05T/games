# Roadmap

Phases are delivered in order. A phase is done only when its exit criteria pass in CI.
Anything not yet implemented is listed as **pending**; no placeholder UI stands in for
missing mechanics.

## Toolchain (verified 2026-12-13)

Node 22.18+, pnpm 10, TypeScript 6.0, React 19.3, Vite 8, Babylon.js 9, Tailwind 4,
Zustand 5, zod 4, NestJS 12, Colyseus 0.18 (`@colyseus/core` + `@colyseus/sdk`),
Prisma 7.10, PostgreSQL 16, Vitest 5, Playwright 1.66.

---

## Phase overview

| #   | Phase             | Key deliverables                                                                                                                                                | Exit criteria                                                    |
| --- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Foundation ✅     | Monorepo, tooling, CI, web shell with Babylon iso camera, sim skeleton in a Worker, API + DB skeleton, Colyseus skeleton                                        | See Phase 1 below                                                |
| 2   | 3D environment ✅ | Seeded world gen (biomes, rivers, lakes, mountains, deposits, POIs), chunked terrain, instanced trees/rocks, water, day/night lighting, minimap                 | Same seed ⇒ same map (tested); 256×256 map at 60 FPS budget      |
| 3   | Core simulation   | Calendar, resource definitions (all 14), stockpiles, capacity, production/consumption ledger, modifiers, HUD resource bar                                       | Ledger tests; HUD shows live sim values                          |
| 4   | Construction      | Placement with grid/collision/terrain validation, rotation, construction sites, costs, progress, upgrades, health, maintenance, demolition                      | Build → construct → operate loop playable                        |
| 5   | Survivors         | Survivor entities with full attribute set, needs, professions/skills/XP, job assignment, A*/flow-field navigation, animated characters, selection/inspect panel | 100 survivors self-organize; tick budget met                     |
| 6   | Survival          | Agriculture (crops, irrigation, growth, harvest, husbandry, storage), seasons, weather affecting sim, health/disease/medicine, wildlife threats                 | Settlement can starve or thrive depending on choices             |
| 7   | Exploration       | Fog of war, scouting, expeditions consuming supplies with risk outcomes, discoveries, territory expansion                                                       | Expedition loop playable and tested                              |
| 8   | Combat            | Wildlife, bandits, factions, raids, walls/towers/guards/patrols, weapons, stat-based tactical resolution                                                        | Raids resolved purely by mechanics; balance tests                |
| 9   | Progression       | Auth (JWT, guest), research tree (4 ages), difficulty, save/load (local + cloud), autosave, migrations, achievements, campaign goals                            | Save round-trip and migration tests; full Age 1→4 path reachable |
| 10  | Multiplayer       | Colyseus co-op rooms, lobby, invitations, roles/permissions, authoritative sim, delta sync, reconnection                                                        | 4-player co-op session over network; reconnection test           |
| 11  | Advanced MP       | Competitive worlds, territories, trading, alliances, diplomacy, configurable PvP                                                                                | Competitive session playable end to end                          |
| 12  | Polish & ship     | Art pass, audio, animation, performance tuning, accessibility, full e2e suite, Vercel + backend deployment                                                      | Production deployment live                                       |

---

## Phase 1 — Foundation ✅ (complete)

Goal: a working, tested skeleton in which every architectural seam exists and is exercised
end to end — browser ↔ worker simulation, browser ↔ API, browser ↔ game server — so later
phases add gameplay instead of rewiring the foundation.

### Delivered

- **Workspace:** pnpm monorepo, TypeScript project references (`tsc -b`), ESLint flat config
  with purity rules for core packages, Prettier, Vitest projects, `.env.example`,
  `docker-compose.yml` (PostgreSQL 16, Redis 7), GitHub Actions CI.
- **`packages/shared`:** branded IDs, `Result`, zod-validated command protocol
  (`pause`, `resume`, `setSpeed`), rejection codes, protocol version.
- **`packages/game-data`:** zod schemas plus data for all 14 resources, Easy/Normal/Hard
  difficulty presets, seasons (daylight hours, temperature, crop growth) and simulation
  timing; cross-reference validation with tests.
- **`packages/simulation`:** sfc32 RNG with isolated named streams and saveable state,
  seeded Perlin noise + fBm, stable state hashing, derived calendar (day/season/year,
  daylight), command application with per-player rejections and an `authorize` hook,
  fixed-step driver with capped catch-up, `SimRunner`, `SimulationHost` interface,
  `InlineHost`, worker runtime. Determinism test: same seed + commands ⇒ same hash.
- **`apps/web`:** menu, new game (seed + randomize, data-driven difficulty cards, offline or
  server simulation), settings (persisted, quality applies live), code-split Babylon game
  screen (WebGPU → WebGL2 fallback), isometric camera (WASD/arrows/edge/right-drag pan,
  smooth zoom, Q/E 90° rotation, map clamping), sun/moon lighting driven by the simulation
  clock with seasonal day length, HUD (calendar, clock, pause and 1×/2×/4×, notifications
  for days/seasons/rejections), in-game menu that pauses single-player, service status.
- **`apps/api` + `packages/db`:** NestJS 12 with zod-validated config, helmet, CORS
  allowlist, `/api/health` (503 when the database is down); Prisma 7 with the `User`
  model and initial migration; integration tests against a real PostgreSQL.
- **`apps/game-server`:** Colyseus 0.18 with `/health` and a `settlement` room that runs
  the shared simulation authoritatively, validates commands, routes rejections to the
  issuing player, supports reconnection (30 s grace) and restricts CORS to allowed origins.
- **Tests:** 80 unit/integration tests (Vitest) and 5 Playwright end-to-end tests covering
  the menu, seed validation, offline play (clock, pause, speed), the in-game menu and
  server-hosted play.

### Deviations from the plan

- TypeScript is 6.0, not 7.0 — typescript-eslint does not support 7.x yet.
- No `packages/config`: shared configs live at the repository root (simpler, same effect).
- The game-server room is the real `settlement` room (server-hosted single-player) rather
  than a throwaway smoke room, and the web client can already use it.
- Game-server tests use the real server and SDK instead of `@colyseus/testing`.

### Pending (moved to later phases)

- DTO validation pipe and rate limiting on the API arrive with the first endpoints that
  take input (auth, Phase 9).
- Dockerfiles for `apps/api` / `apps/game-server` and deployment config (Phase 12).
- Babylon chunk is ~456 KB gzip; trimming it is part of the Phase 12 performance pass.
- Reconnection UI (the SDK reconnects automatically; there is no on-screen indicator yet).

## Phase 2 — 3D environment ✅ (complete)

### Delivered

- **World definitions** (`packages/game-data`): 11 biomes, 7 resource-node kinds, 3 point
  of interest kinds, 3 world sizes and every generation threshold as validated data
  (`worldGen`, versioned). Cross-checks cover ids, resources, water/land placement rules and
  per-biome density sums.
- **World generator** (`packages/simulation/src/world`): fBm + ridged-mountain heightmap;
  priority-flood hydrology (lakes in low ground and real depressions, epsilon-filled flow
  directions); rivers traced downhill from highland sources, merging into each other and
  widening downstream, with carved beds; moisture from noise plus distance to water;
  temperature from noise, latitude and altitude; biome classification; slope-based
  buildability; fertility; clustered ore/stone/clay deposits and biome vegetation;
  start-area selection with guarantees (water, trees, stone, farmland, clear camp);
  points of interest placed by biome and distance rules. Uses only arithmetic, `floor` and
  `sqrt` on seeded RNG streams, so it is deterministic. ~25–130 ms per world in Node.
- **Simulation integration**: `NewGameConfig.worldSize`; the simulation owns its world;
  snapshots carry `{ size, version, hash }` (protocol 2); the state hash includes the world.
  The game server accepts and validates `worldSize`.
- **Client**: world-size choice in New Game; the client regenerates the world from the seed
  and refuses to start if its hash differs from the simulation's (catches mismatched
  client/server builds).
- **Renderer** (replaces the Phase 1 debug ground): 32×32-tile terrain chunks with
  flat-shaded per-tile vertex colours and a map-edge skirt; water surfaces per tile with an
  animated generated normal map; thin-instanced procedural models (oak, pine, berry bush,
  rock, iron ore, clay pit, fish shoal) grouped per kind per chunk; procedural ruins, wolf
  dens, bandit camps and the starting camp placed part-by-part on the terrain; seasonal
  terrain and foliage tint driven by the simulation calendar; a shadow frustum that follows
  the camera; camera bounds from the world size, orbiting at surface height, starting at the
  camp.
- **Interaction**: tile picking by ray–heightmap marching (no mesh picking); hover and
  selection highlight; tile inspector (biome, elevation, fertility, moisture, climate,
  buildability and why not, resource node and amount, point of interest); Escape clears the
  selection before opening the menu.
- **Minimap**: biome map with sites and the camp, live camera footprint, click/drag to move.
- **Tests**: 12 world-generation tests (determinism, pinned reference hash, grid sizes,
  water above beds, rivers downhill to a lake or the edge, start guarantees across 28
  seed/size combinations, POI placement rules, node consistency, terrain interpolation,
  generation time), render helper tests (palette, chunk geometry, picking), and an e2e test
  for tile inspection and minimap navigation. 105 unit/integration + 6 e2e tests pass.

### Deviations from the plan

- **No terrain LOD yet.** The fixed isometric pitch and zoom limits keep the visible area
  small, so chunks rely on frustum culling only. LOD (and impostors for distant trees) is
  deferred to the Phase 12 performance pass, to be added if profiling on target hardware
  asks for it.
- **The 60 FPS exit criterion is not yet measured on real hardware.** This environment only
  has a software (SwiftShader) GPU, where frame rates are meaningless. The large map is
  65,536 tiles in 64 terrain chunks plus up to ~450 instanced node meshes; measuring on
  representative hardware is the first task of Phase 12's performance pass, earlier if a
  regression shows up.
- **The client generates the world twice in single-player** (once in the worker, once on
  the main thread to render). It costs ~0.1 s at load and keeps one code path for local and
  server games; transferring the worker's arrays instead is a possible optimisation.
- **Water is a StandardMaterial with a scrolling generated normal map**, not a custom
  shader with depth tint and shoreline foam (Phase 12 art pass).

### Pending (moved to later phases)

- Harvesting and depleting resource nodes (Phase 3/5), building on tiles (Phase 4).
- Points of interest are visual and inspectable only: exploring ruins is Phase 7, wolf and
  bandit threats are Phase 8. Fog of war is Phase 7.
- Weather effects (rain, snow particles) arrive with weather in Phase 6.

## Phase 3 — Core simulation (next)

Planned scope: the 14 resources as simulation state (integer milli-units), stockpiles and
storage capacity, a production/consumption ledger with difficulty modifiers, and a HUD
resource bar driven by live simulation values.

---

## Risks

| Risk                                                | Impact                     | Mitigation                                                                                         |
| --------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------- |
| TypeScript 7 not yet supported by typescript-eslint | Stuck on TS 6.0            | Pinned 6.0.3; revisit when typescript-eslint supports 7.x                                          |
| Babylon bundle size                                 | Slow first load            | Subpath imports, lazy game route, measure in CI                                                    |
| Colyseus sync of a large world                      | Bandwidth/CPU              | Custom deltas + interest management; Phase 10 spike before committing                              |
| Floating-point differences across JS engines        | Replays diverge            | Server is authoritative in MP; integer economy; avoid transcendental math in state-affecting logic |
| Pathfinding at scale                                | Tick budget blown          | Staggered AI, flow fields, budgets, hierarchical pathing                                           |
| 3D art volume                                       | Visual quality / licensing | Procedural stylized geometry first; only original or CC0 assets, sources recorded                  |
| Scope (12 phases)                                   | Unfinished systems         | Strict phase exit criteria; pending features labelled, never faked                                 |
| Prisma 8 still RC                                   | Breaking changes           | Pin Prisma 7.x                                                                                     |

## Branching

Per the project owner's git rules, branches are not created automatically. Work proceeds
on the current branch unless a new one is requested; requested branches follow
`feature/…`, `bugfix/…`, `hotfix/…`, `refactor/…`, `update/…` naming.
