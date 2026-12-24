# Architecture

Status: **Phase 1 implemented** (foundation). This document is the source of truth for how the
game is structured. Update it whenever a decision below changes, and record the reason.

Working title: **Frontier** (placeholder; rename freely).

---

## 1. Guiding principles

1. **One simulation, many hosts.** All gameplay rules live in a single, pure TypeScript
   simulation package. The same code runs in a browser Web Worker (offline single-player),
   in a Colyseus room (multiplayer, server-authoritative) and in tests. The UI and renderer
   never decide game outcomes.
2. **Clients send intents, never state.** Every player action is a typed, validated
   _command_ (`PlaceBuilding`, `AssignWorker`, …). The simulation validates it and either
   applies it at a tick boundary or rejects it with a reason. Resource quantities, combat
   results and research progress are only ever computed by the simulation.
3. **Data-driven balance.** Buildings, resources, professions, crops, technologies, events
   and difficulty modifiers are declared in `packages/game-data`, validated by zod schemas.
   Systems read numbers from definitions; no balance constants in system code.
4. **Simulation rate ≠ frame rate.** The simulation advances on a fixed tick. The renderer
   interpolates between simulation states at display rate. React UI updates at a throttled
   rate (~4 Hz), not per frame.
5. **Deterministic by construction.** Seeded RNG streams, integer resource arithmetic, no
   `Math.random`, `Date.now` or iteration over unordered collections inside the simulation.
   Same seed + same command log ⇒ same state hash.
6. **Performance is a feature.** Budgets are defined up front (§11) and checked
   continuously, not at the end.

---

## 2. Repository layout (pnpm workspace monorepo)

```
games/
├─ apps/
│  ├─ web/            React + Vite + Babylon.js + Tailwind + Zustand client (Vercel)
│  ├─ api/            NestJS REST API: auth, profiles, cloud saves, achievements
│  └─ game-server/    Colyseus server: multiplayer rooms running the shared simulation
├─ packages/
│  ├─ shared/         Cross-cutting types: IDs, Result, command/event protocol, zod helpers
│  ├─ game-data/      Data definitions + zod schemas + cross-reference validation
│  ├─ simulation/     Deterministic game simulation (world gen, systems, saves, migrations)
│  └─ db/             Prisma schema, migrations and generated client (used by api + game-server)
├─ e2e/               Playwright end-to-end tests
├─ infra/             Local infrastructure helpers (database init scripts)
├─ docs/              Architecture, roadmap, ADRs
├─ docker-compose.yml PostgreSQL + Redis for local development
└─ .github/workflows  CI (typecheck, lint, test, build, e2e smoke)
```

Why a monorepo: the simulation and protocol types must be identical in the browser, the
game server and tests. Workspaces give that without publishing packages. Shared tooling
config (`tsconfig.base.json`, `eslint.config.js`, `vitest.config.ts`) lives at the root.

Build model:

- Node-side projects (`packages/*`, `apps/api`, `apps/game-server`) are TypeScript project
  references built with `tsc -b` into `dist/` (ESM, `nodenext` resolution).
- Workspace packages also export a `@frontier/source` condition pointing at their `src/`.
  Vite and Vitest resolve that condition, so the web app and tests use sources directly
  with no build step and full HMR.
- TypeScript is pinned to 6.0: typescript-eslint does not yet support 7.x.

Dependency direction (enforced by lint rules — arrows mean "may import"):

```
apps/web ─────────┐
apps/game-server ─┼──► packages/simulation ──► packages/game-data ──► packages/shared
apps/api ─────────┘            │                                        ▲
     │                         └────────────────────────────────────────┘
     └──► packages/db  (game-server also uses db)
```

`packages/simulation`, `packages/game-data` and `packages/shared` must never import Babylon,
React, DOM or Node APIs, Colyseus or Prisma, and must not use `Math.random`, `Date`,
timers or `console`. ESLint enforces this (`eslint.config.js`), and their tsconfig loads no
ambient environment types, so timer globals do not even type-check.

---

## 3. Runtime topology

```
 ┌──────────────────────────── Browser ────────────────────────────┐
 │  React UI (screens, HUD)  ◄── Zustand stores (throttled)         │
 │        │ intents                     ▲                           │
 │        ▼                             │ view model                │
 │  GameClient ──commands──► SimulationHost ──deltas/events──┐      │
 │        │                    │                             │      │
 │        ▼                    ├─ LocalWorkerHost ──► Web Worker (simulation)   [offline SP]
 │  Babylon renderer           └─ RemoteHost ──WebSocket──┐  │      │
 │  (reads view model, interpolates)                      │  │      │
 └────────────────────────────────────────────────────────┼──┼──────┘
                                                          ▼
                       ┌──────────── game-server (Colyseus) ─────────────┐
                       │ CoopSettlementRoom / CompetitiveWorldRoom        │
                       │   runs packages/simulation authoritatively       │
                       │   validates commands, broadcasts deltas          │
                       └───────┬───────────────────────────┬─────────────┘
                               │ Prisma (snapshots)        │ presence/driver (scale-out)
                               ▼                           ▼
   apps/api (NestJS) ──► PostgreSQL                      Redis
   auth, profiles, saves, achievements
```

Authentication: the API issues JWTs signed with an asymmetric key (EdDSA). The game server
only holds the public key and verifies tokens in Colyseus `onAuth`.

---

## 4. Simulation core (`packages/simulation`)

### 4.1 State model

- **World** — immutable-per-seed terrain (heightmap, biome, moisture, fertility, water,
  resource deposits) generated from `(seed, worldGenConfig)`, plus a mutable overlay of
  changes (harvested trees, depleted deposits, built tiles, revealed fog).
- **Entities** — survivors, buildings, resource nodes, animals, hostile units, expeditions.
  Survivors are plain objects in an id-ordered list with dense numeric ids; a hundred cost
  about 0.01 ms per tick, so struct-of-arrays stores wait until profiling asks for them.
  Buildings are a list too; nodes are an overlay over the world's immutable node table.
- **Economy** — per-settlement stockpiles stored as integers in milli-units (×1000) to avoid
  float drift; capacity derived from storage buildings.
- **Settlements** — one per player in competitive mode, one shared in co-op and single-player.

### 4.2 Tick pipeline

Fixed tick (default 10 ticks/s real time at 1× speed; game-time per tick is configured in
`game-data`). Speed multipliers run more ticks per real second; pause runs none. Systems
run in a fixed order:

1. Apply queued commands (validated; rejections emitted as events)
2. Time & calendar (day/night, season)
3. Weather
4. Needs (hunger, thirst, energy, health, morale)
5. AI decision-making — **staggered**: each survivor re-plans every N ticks, bucketed by ID,
   so cost per tick is constant regardless of population
6. Pathfinding requests (budgeted per tick; results cached)
7. Movement
8. Work & production, construction, agriculture
9. Threats & combat
10. Economy settlement (consumption, spoilage, capacity clamps)
11. Research, exploration, fog of war
12. Events, notifications, achievements; delta emission

Each system is a module with `(state, ctx) => void` and its own RNG stream
(`rng.fork('weather')`) so adding a random call in one system does not perturb others.

Implemented today: commands, then `calendarSystem`, `weatherSystem` (hourly: draws the next
spell when one ends, storm wear), `economySystem` (hourly:
ledger roll, spoilage, heating, regrowth), `survivorSystem` (hourly needs, meals and
arrivals; job assignment when something changed; every tick each survivor's goal, arrival,
task and labour, then budgeted path planning) and `buildingSystem` (hourly construction and
production from the labour survivors delivered; upkeep at midnight). Weather, threats,
research slots in with its phase. `explorationSystem` (every few ticks: the fog lifts
around survivors and, when the layout changes, buildings) runs after survivors, then
`expeditionSystem` (parties away: a reckoning once a day and stage changes), then
`wildlifeSystem`.

### 4.3 Commands, events, deltas

- `Command` — discriminated union, zod-validated at the transport boundary _and_ checked
  against game rules inside the simulation (permissions, cost, placement, prerequisites).
- `SimEvent` — things that happened (building completed, survivor starving, raid spotted).
  Drives notifications, sound and achievements.
- `Delta` — changed entities/fields since the last emitted delta. Full `Snapshot` on load,
  join and reconnect. Both are serializable and transport-agnostic.
- `stateHash()` — stable hash of the canonical state for determinism tests and desync detection.

### 4.4 Simulation hosts

```ts
interface SimulationHost {
  readonly kind: 'inline' | 'worker' | 'remote';
  start(config: NewGameConfig): Promise<SimSnapshot>;
  load?(save: unknown): Promise<SimSnapshot>; // local hosts only
  save?(): Promise<SaveGame>; // local hosts only
  send(command: Command): number; // returns the command's sequence number
  onDelta(listener: (delta: SimDelta) => void): Unsubscribe; // deltas carry events
  onError(listener: (message: string) => void): Unsubscribe; // fatal failures only
  dispose(): void;
}
```

Speed and pause are ordinary commands (`setSpeed`, `pause`, `resume`), so they are
validated and authoritative like everything else. `SimRunner` + `FixedStepDriver` turn
elapsed real time into whole ticks (capped catch-up, no spiral of death); every host feeds
them from its own clock. **Skipping the night** is a command too (`skipNight`, only after
sunset): it sets `skipUntil` to the next sunrise and the runner then steps at
`timing.nightSkipTicksPerSecond` until that tick, so the night plays out exactly as it
would have, only faster. Pausing cancels it; clients see `clock.skipping`. With
`setAutoSkipNight` on (saved with the game, `clock.autoSkip`), the simulation starts the
skip itself at every nightfall, or on resuming at night.

- `LocalWorkerHost` (`apps/web`) — offline single-player; simulation in a Web Worker so
  rendering stays smooth. The worker logic itself (`createWorkerRuntime`) lives in the
  simulation package with injected timers, so it is unit-tested in Node.
- `RemoteHost` (`apps/web`) — Colyseus client; used for server-hosted single-player today
  and multiplayer in Phase 10 (server hosting is what makes achievements/leaderboards
  trustworthy — offline saves are only trusted for the player's own progress).
- `InlineHost` (`packages/simulation`) — same thread, used by tests and headless benchmarks.

### 4.5 World generation

`generateWorld({ seed, size, data })` in `src/world/generate.ts` builds an immutable
`World` (typed-array grids, row-major, tile `(x, z)` at `z * size + x`):

1. **Height** at tile corners: fBm noise plus ridged noise masked into mountain ranges,
   normalised to [0, 1]; tile elevation is the mean of its corners.
2. **Lakes**: priority-flood fill (Barnes 2014) marks low ground (`levels.lake`) and real
   depressions (deep and large enough) as lakes with a flat surface.
3. **Rivers**: an epsilon-filled flood gives every tile a strictly lower neighbour; rivers
   start at highland tiles (longest drainage first, spaced apart), follow that flow to a lake
   or the map edge, merge into earlier rivers, widen downstream, and carve their beds. Water
   surfaces never rise downstream.
4. **Climate**: moisture (noise + distance to water), temperature (noise + latitude −
   altitude).
5. **Biomes, buildability, fertility** from elevation bands, climate thresholds, slope and
   river proximity.
6. **Resource nodes**: noise-clustered deposits (iron, stone, clay) then per-biome
   vegetation, one RNG draw per tile in scan order so placement is order-stable.
7. **Start area**: the best-scoring flat site near the centre, then guarantees (water,
   trees, stone, farmland within `start.radius`; a cleared camp).
8. **Points of interest** by biome, distance from the start and spacing.
9. **Hash** over every grid, node, river, POI and the start.

All parameters live in `game-data` (`worldGen`). Determinism rules: seeded RNG streams
(`world::<version>::<stage>`), only `+ − × ÷`, `floor` and `sqrt` (exactly specified by
IEEE 754, so every engine agrees), fixed iteration orders, heap ties broken by index.
`worldGen.version` must be bumped whenever output changes for an existing seed; a test pins
the hash of a reference seed so accidental changes fail CI. The world is never sent over
the network: snapshots carry `{ size, version, hash }`, clients regenerate it and compare
hashes. Saves will store only the mutable overlay (Phase 9).

### 4.6 Economy

`economy/` holds the stockpile (`Record<ResourceId, milli-units>`), the survivor count and a
two-day ledger. Every change goes through `addResource`/`takeResource`, which clamp to
capacity and to zero and record a signed flow by source, so the ledger always adds up to the
stock change. Capacity is per storage kind, summed from finished buildings' storage
(the survivor camp included), and shared by every resource stored there. Modifiers are derived on demand from
difficulty and season (`activeModifiers`) and multiplied per target (`factorFor`); nothing
stores a modifier, so they cannot go stale.

The economy system runs on hour boundaries only (`secondOfDay % 3600 === 0`; the timing
schema guarantees ticks land on every hour). At midnight it rolls the ledger and applies
spoilage. At night it burns the heating fuels in data order, in proportion to how far the
temperature is below comfort, and records whether the settlement went cold. Weather adds a
spoilage modifier. (Meals moved to the survivor system in Phase 5: each survivor eats
from the shared stock, most perishable food first, and drinks.) Shortfalls go into the ledger's unmet
needs and out as `shortage` events. An economy `revision` counter decides when a delta
carries the economy view.

### 4.7 Buildings

`buildings/` holds placed buildings (`type`, top-left tile, quarter-turn rotation, completed
level, an optional `construction` with target level, milli builder-hours and what was paid,
workers, health, invested cost, workshop progress and a status). The survivor camp is
building 1, pre-placed on the world's start.

- **Placement** is one pure function, `checkPlacement(ctx, type, x, z, rotation)`, over a
  context of world, data, age, an occupancy grid (`buildOccupancy`: building id per tile)
  and a node-amount lookup. The simulation runs it when an order arrives; the client runs
  the same function on its own copy of buildings and node amounts for the live preview, so
  the preview cannot disagree with the verdict (a unit test asserts they match).
- **Operations** (`operations.ts`) are the only writers: place (pay, then add a site),
  upgrade, demolish (refund), set workers. Each returns a reason on failure, which commands
  turn into `commandRejected` events. Every change bumps `buildings.revision`.
- **The building system** runs hourly after the survivors. It turns the builder-hours
  delivered by builders on site into construction and completes levels, then runs
  production from the worker-hours delivered by workers present in id order: gathering takes from the nearest nodes in range
  (doubled integer distances, ties by id), collecting draws an unlimited resource, crafting
  accumulates worker-hours into batches. Output is scaled by difficulty and condition and
  limited by free storage. At midnight it charges upkeep (all or nothing per building),
  repairs or decays, and removes collapsed buildings.
- **Moving exhausted gatherers**: at midnight a gathering building with `autoRelocate` on
  and nothing left in reach is moved by `relocateBuilding`: `bestSite` scans valid sites
  within `construction.relocationRadius` of the camp for the most `siteValue` (units left
  in reach) per distance, orders a new building there (paid in full, keeping its wanted
  workers) and demolishes the old one for the usual refund. A move that fails is announced
  once (`relocationBlocked`) and retried nightly. `relocateBuilding` is also a command
  ("Move now"), and `setAutoRelocate` toggles it.
- **Placement overlay**: while placing, the client runs the same `checkPlacement` for every
  tile around the view and `siteValue` to grade it (resources in reach, soil and water for
  fields), tinting valid tiles green, brighter for better spots.
- **Farms and herds** (`farming.ts`): a finished field gets a `FarmState` (crop, stage,
  growth in millionths, labour, yield left, fertility and irrigation measured once) and a
  pen a `HerdState` (animals, care delivered, hunger). Each hour the system advances growth
  and checks frost; workers' labour plants and harvests; at midnight ripe crops lose some
  yield and herds eat, produce, breed (RNG stream `livestock`) and are culled to capacity.
- **Nodes**: the world's nodes are immutable; `state.nodes` records the amount left in
  harvested ones only. Deltas carry the ids that changed; a depleted blocking node no
  longer blocks placement.

### 4.8 Survivors and navigation

`survivors/` holds the survivors (`survivors.ts`: attributes in milli-points, skills as
milli-hours of practice, task, goal, route, job, home), routes (`routes.ts`), navigation
(`navigation.ts`), job and home assignment (`jobs.ts`), needs and mood (`needs.ts`) and
health (`health.ts`: illness, injuries, patients and diet).

- **Assignment** runs when something changed (a building finished, a target moved, someone
  died) and every hour. It is stable: survivors keep their jobs unless released (newest
  hire first). Vital buildings are filled first; each opening takes the survivor with the
  most practice in that trade. The unassigned build sites in id order. Profession follows the job.
- **Goals**: the schedule (work hours, evening, bedtime, rest when exhausted) picks a goal per
  survivor each tick: work at the job, build at a site, home, or the camp. A gatherer's goal
  is a node in range of the hut; a changed goal discards the route.
- **Navigation grid**: per-tile step cost from the biome's movement cost (water impassable),
  blocking nodes cost more, building footprints are impassable unless the building is
  walkable (camp, stockpile yard). It is rebuilt when buildings or depleted nodes change.
- **A\*** (`Pathfinder`): octile heuristic, no corner cutting, rectangular goals, its own
  binary heap with priorities captured at push (decrease-key by re-push), stamp-based
  scratch arrays so a search allocates nothing. Searches draw on a per-tick node budget
  (`pathBudgetPerTick`) and each is capped (`maxSearchNodes`); survivors who were not served
  wait for the next tick. Straight runs are merged into one segment.
- **Routes** are corner points with arrival times in milli-ticks. Position is a pure function
  of the route and the tick (`positionAt`), so the simulation only compares the tick with the
  arrival time and the client interpolates the same route every frame: smooth movement with
  deltas sent only when a route or task changes.
- **Labour**: a survivor at their workplace during working hours adds their work speed
  (skill × morale × tiredness, in permille) to the building every tick; the building system
  spends it as worker-hours each hour.
- **Needs** update hourly (hunger, thirst, energy by task, health from starvation,
  dehydration and cold, healing); meals at set hours, as varied as the stores allow;
  happiness tends to a target and morale to happiness less grief. Death removes the survivor
  and is sent as `departed` in the delta.
- **Health** runs inside the hourly needs: work accidents for those working or building,
  the hour of any illness or injury (harm, recovery at a pace set by bed, a healer and
  medicine), then a roll for new illness from data-driven chances, risks and contagion
  between people sharing a home or workplace (the `health` RNG stream). Survivors too ill
  to work are recovering; when there is a staffed healer's hut with room they are assigned
  to it as patients (with jobs and homes) and their goal becomes `treatment`.
- **Immigration** at midday when there are free beds, enough supplies and good morale.

Flow fields and hierarchical paths are deferred: the measured cost of A* with a shared
budget is far inside the tick budget at 100+ survivors.

**Wildlife** (`wildlife/wolves.ts`, `wildlifeSystem`, after survivors): wolf packs set out
on the hour from dens near the camp when they have prey (a survivor outside any bed and
ward, else a pen beyond every ward), walk routes planned on the survivors' navigation grid
(`timedRoute` is shared), re-plan as people move, strike when within range and go home.
Wards come from building data (`ward` tiles around the footprint). Packs are sent whole in
deltas when the wildlife revision changes; clients interpolate their routes like survivors.

**Exploration** (`exploration/fog.ts`, `explorationSystem`, after survivors): the fog of
war is a bitset of 32-bit words in `SimState.exploration` (tile `i` is bit `i & 31` of word
`i >> 5`), so it stays small in saves and snapshots. `ctx.reveal(x, z, r)` lifts it within a
disc, records newly explored tiles for the next delta (`revealed`) and emits `poiSighted`
for points of interest among them. Survivors reveal every few ticks; buildings when the
layout key (ids and levels) changes. Placement takes an optional `explored` predicate, so
the client's preview applies the same rule. Scouting is a survivor goal (`purpose:
'scout'`, a target tile instead of a building) chosen before work while `survivor.scout` is
set; at night the goal is dropped so the scout camps where they stand.

**Expeditions** (`expeditions/expeditions.ts`, `expeditionSystem`): journeys beyond the
map to destinations defined in data. Launching (a command) packs rations from the stores
(ledger source `expeditions`) and moves the members' full survivor records out of
`survivors.list` into the expedition, reported to clients as `departed`; every system that
iterates survivors (meals, needs, jobs, wolves) therefore ignores them without special
cases, and immigration counts them as holding a bed. Command handlers get `emit` and
`survivorRemoved` in their context for this. Each expedition has a stage (`outbound`,
`searching`, `returning`) with an end tick, and is reckoned once per day away from its
departure tick on the `expeditions` RNG stream: rations eaten from what it carries,
conditions running their course, a possible mishap, finds while searching, deaths, and
turning back when someone is badly hurt or the rations would not cover the way home.
On return the members rejoin the list (kept in id order) at the camp with the haul and
any uneaten rations. Snapshots carry `expeditions`; deltas carry the full list when the
expeditions revision changes.

**Sites** (`exploration/sites.ts`): points of interest whose kind has a site definition in
data (`data.sites`, so far ruins) can be searched once. The `searchSite` command reuses
scouting: it sets `survivor.scout` with a `poi`, and on arrival the scout becomes a
searcher (`survivor.search`, goal purpose `search`, task `searching`). Searchers work
through the daylight and camp on the site at night; each tick of searching adds their
efficiency to `discoveries.progress[poi]`, and on the hour they risk an injury. When the
labour reaches the site's need, a finding is drawn by weight on the `discoveries` RNG
stream: goods (ledger source `discoveries`, scaled by the best searcher's skill), people
who join, an old map (`ctx.reveal` around the nearest unexplored points of interest, which
reports them as sighted) or nothing; the site is recorded in `discoveries.searched` and
everyone searching it goes back to their usual day. Snapshots carry `sites`; deltas carry
them when progress moves a whole percent or a finding is made.

**Territory** (`exploration/territory.ts`): the settlement's land is derived, not stored.
Every finished building whose level has a `claim` (the camp, outposts) claims the tiles
whose centres lie within that many tiles of its footprint's centre; `territoryOf` turns the
claims into a mask, cached per world until the claims change (`claimsKey`). Placement takes
it as `PlacementContext.claimed`, so new buildings, relocations and the client's preview
all refuse unclaimed land (`outsideTerritory`). Sites still going up claim nothing, and an
upgrade keeps its level's claim until it finishes. The simulation compares the territory
after every tick with the last one it saw (held outside the state, and set again on load)
and emits `territoryChanged` with the new size and the change. Clients compute the same
mask from the buildings they hold, so neither saves nor the protocol carry it; the client
draws its border (`borderTiles`, `TerritoryView`) on the terrain and the minimap.

**Raids** (`combat/raids.ts`, `combatSystem` after wildlife): `state.combat` holds the
bands out (`Raid`: bandit camp, raiders who set out, the band's remaining health, position
and route like a wolf pack, stage `approaching` / `fighting` / `fleeing`, the rally tile
and loot) and each camp's rest. On the hour a camp may send a band (`combat` RNG stream).
Every tick bands march on the camp along the nav grid; once within the alarm range they
set a rally tile and the survivor system gives everyone fit to fight (`canFight`) a
`defend` tile goal. Defenders within the engage range halt the band (the rally moves onto
it); blows are exchanged once per round. Raiders standing = remaining health ÷ a raider's
health; the band flees at its break share. Unopposed within the loot range it takes stores
(`takeResource`, source `raids`). Snapshots carry `raids`; deltas carry them when the
combat revision changes.

**Walls and watchtowers**: buildings with `barrier` (palisade, gate) block raiders even
when survivors may walk through them (gates). Bands plan on a siege grid derived from the
walking grid (cached per grid in a `WeakMap`): barrier tiles cost `wallDetour` steps and
are marked `solid`, which the pathfinder treats as blocking diagonal corner-cutting. The
route is cut at the first barrier tile, stored as `raid.breach`; at it the band is
`breaching` and each round deals `wallDamage` per raider less the level's `armour`, and
removes the building when its health runs out. `raid.plan` records the layout key the
route was planned on, so bands re-plan when the layout changes. Levels with `tower`
shoot once a round per crew member at the nearest band in range; `state.combat.posts`
(survivor → tower) is filled while a rally exists, and the survivor system gives posted
survivors a `defend` goal at their tower (a building goal, so they are not counted among
the defenders fighting below).

**Guards and arms**: `armsFor` pairs the `combat.arms` defs (best first) with how many
fighters the stock can equip one each; in each round the defenders, in order, take them,
and a weapon that breaks costs `perFighter` of its resource (ledger source `arms`). A
fighter's combat level (from `experience.combat`, like other skills) adds
`skill.hitPerLevel` to aim and `skill.damagePerLevel` to blows; each round fought adds
`practiceFactor` rounds of practice. Guards are survivors whose job is at a building with
the `guard` profession (production `drill`, which produces nothing); `manTowers` posts
them before anyone else.

**Clearing lairs** (`combat/assaults.ts`, also run by `combatSystem`):
`state.combat.assaults` holds parties (`Assault`: lair, member ids, how many set out and
were lost, stage `marching` / `fighting`, and the lair's holders as a `Foe`, rolled on the
`combat` stream on the first tick). The survivor system gives members an `assault` tile
goal at the lair ahead of everything but care. Members at the lair (no route, within
`engageRange`) fight `fightRound` against the lair's `ThreatDef` — the same round as
raids, generalised over any foe. At the break share the lair is added to
`state.combat.cleared`, which `raidsSetOut` and `packsSetOut` skip; spoils are added with
ledger source `spoils`. Snapshots carry `assaults` and `cleared`; deltas carry them with
`raids` whenever the combat revision changes.

### 4.9 Saves and migrations

`SaveGame = { saveVersion, gameDataVersion, world: { size, version, hash }, state, rng }`
(`save.ts`): the whole authoritative `SimState` (plain JSON by design) plus every RNG
stream's state. The world itself is not saved: loading regenerates it from the seed and
refuses the save if the world hash differs. `Simulation.save()` / `Simulation.load()`; a
loaded game continues tick for tick as if it had never stopped (tested by hash).

`SAVE_VERSION` is bumped whenever `SimState` changes shape, with a pure migration
`vN → vN+1` in `MIGRATIONS`, chained on load. Saves from a newer game, damaged saves and
saves naming buildings or crops the data no longer has are refused with a player-facing
reason, never silently discarded.

The web client keeps saves in `localStorage` (`game/saves.ts`): one slot per game, which
that game keeps saving over (from the menu, on exit, every two in-game hours and when the tab is hidden), plus an index of
summaries for the Continue button and the load screen. A save is a few kilobytes plus
1–2 kB per survivor. Cloud saves (API + accounts) remain Phase 9.

---

## 5. Game data (`packages/game-data`)

- TypeScript modules exporting typed definitions: `resources`, `buildings`, `professions`,
  `crops`, `animals`, `technologies`, `ages`, `weather`, `events`, `threats`, `difficulty`,
  `achievements`, `worldgen`.
- zod schemas validate every definition at test/build time, plus cross-reference checks:
  costs reference existing resources, tech prerequisites form a DAG, every building's
  production chain is reachable from the tech tree, etc.
- Definition IDs are string-literal unions, so a typo in a building ID is a compile error.
- Difficulty is a set of multipliers applied to definitions, never `if (hard)` branches.

---

## 6. Client (`apps/web`)

Layers, each with one responsibility:

| Layer                              | Responsibility                                                                                                                                                                                                                                                               | Talks to                           |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| **Screens / UI** (React, Tailwind) | Menus, HUD, panels, dialogs                                                                                                                                                                                                                                                  | Zustand stores, GameClient intents |
| **State** (Zustand)                | `appStore` (screen, settings, auth), `hudStore` (throttled time, economy, notifications, ledger toggle), `worldStore` (world, buildings, survivors, node amounts, hovered/selected tile, building or survivor, placement draft, build menu, population list, view footprint) | Written by GameClient              |
| **GameClient**                     | Owns the `SimulationHost`, maintains the view model from deltas, turns intents into commands                                                                                                                                                                                 | Host, renderer, stores             |
| **Renderer** (Babylon)             | Scene, camera, terrain, instances, lighting, weather FX, interpolation                                                                                                                                                                                                       | Reads view model; emits picks      |
| **Input**                          | Pointer/keyboard → camera moves or intents (select, place, rotate)                                                                                                                                                                                                           | Renderer (picking), GameClient     |

Rules: React never holds Babylon objects; the renderer never reads React state; per-frame
data never goes through Zustand.

Rendering approach:

- Engine: WebGPU when supported, WebGL2 fallback. ES-module subpath imports from
  `@babylonjs/core` for tree-shaking; the game route is code-split from the menus.
- Camera: isometric `ArcRotateCamera` with locked pitch, 90° rotation snaps (Q/E), zoom
  limits, WASD/edge/drag panning with smoothing, clamped to map bounds; optional orthographic mode.
- Terrain (built): 32×32-tile chunks, four vertices per tile (so the fog of war lifts tile
  by tile). Normals are taken at tile corners, so slopes light smoothly, and each corner's
  colour averages the tiles meeting there (biome colour, broad patches and fine speckle,
  altitude and slope shading, seasonal tint), so biomes blend; a skirt closes the map edge. Chunks are frustum culled; LOD is deferred
  until profiling asks for it.
- Resource nodes (built): one thin-instanced mesh per node kind per chunk, so whole chunks
  cull together. Each chunk mesh owns its geometry: sharing one Geometry between
  thin-instanced meshes makes Babylon reuse the cached vertex-array binding (instance
  buffers included), so every chunk would draw the same instances. Thin-instanced meshes
  must not use `freezeWorldMatrix()`.
- Points of interest and the camp (built): procedural primitives merged per site, each
  part placed on the terrain height.
- Buildings (built): `BuildingsView` keeps one merged, vertex-coloured mesh per building,
  rebuilt only when its model key (type, level, construction stage, status marker) changes.
  Models are built around the footprint centre and rotated in quarter turns; a slab hides
  the small ground rise placement allows. The placement preview is the same model in a
  translucent green or red material over a `FootprintMarker` (a terrain-following tile
  rectangle with an outline, also used for hover and selection). Depleted nodes and nodes
  under buildings are hidden by zero-scaling their thin instances.
- Characters (built): `SurvivorsView` draws every survivor with four thin-instanced meshes
  (torso, head, arm, leg); each figure writes six instance matrices per frame from a pose
  (`survivorPose.ts`: walk, chop, build, stand, sleep, hidden) chosen by the simulation task.
  Shirts take the profession's colour and heads a per-survivor skin and hair tone. Positions
  come from the routes, interpolated every frame; a ring marks the selected survivor.
- Lighting: sun/moon directional light on a day cycle, hemispheric ambient, a shadow map
  that follows the camera (softened PCF, sky-lit rather than black), ACES tone mapping with a
  light vignette, and an always-on distance haze tinted by time of day and thickened by fog.
  Models bake a vertical darkening (`Part.shade`) into their vertex colours as a cheap
  ambient-occlusion stand-in.
- World overlay (built): `game/WorldOverlay.ts` keeps HTML labels over the canvas, placed
  every frame through `GameRenderer.projector()`: building icons (name and staffing on
  hover), the selected building's floating panel (`panelAnchor`), name tags for its workers
  (whose beams `SurvivorsView` draws), and red markers on raiders and wolf packs that pin to
  the screen edge with an arrow while out of view. Label text and edge placement are pure
  functions in `overlayModel.ts`. It reads views only; DOM writes are transforms.
- Water (built, basic): per-tile quads at the generated surface height, StandardMaterial
  with a generated, scrolling ripple normal map. Planned: custom material (depth tint,
  shoreline foam).
- Weather (built): `WeatherView` runs CPU particle systems for rain (vertical streaks) and
  snow in a box that follows the camera's focus, and eases cloud cover, fog and lightning
  flashes, which `applyDaylight` folds into the sun, ambient light, sky colour and scene fog.
  Purely visual; low quality emits fewer particles. Wind on vegetation is not built.
- Picking (built): rays from the camera are clipped to the map box and marched against the
  terrain/water surface, then refined by bisection (`render/world/terrainPick.ts`, unit
  tested). Buildings are picked through the client's occupancy grid (the building on the
  tile under the pointer). Survivors are picked first, in screen space: a click within
  about a body's width of the line from a figure's feet to its head selects it.
- Minimap (built): a canvas painted once from the world grids, with an SVG overlay of the
  camera's ground footprint; clicking moves the camera.
- Art: stylized low-poly; procedural geometry first, then original or CC0 glTF assets
  compressed with meshopt/Draco and KTX2 textures, lazy-loaded per age/biome.

---

## 7. Backend API (`apps/api`)

NestJS modules: `config` (zod-validated env), `health`, `auth`, `users`/`profiles`,
`saves`, `achievements`, `worlds` (multiplayer world metadata), `prisma`.

- Passwords: argon2id. Access JWT (15 min) + rotating refresh tokens stored hashed with
  reuse detection. Guest accounts are real user rows flagged `isGuest`, upgradable to full
  accounts without losing data.
- Validation on every DTO, rate limiting, helmet, strict CORS allowlist.
- Initial Prisma models: `User`, `RefreshToken`, `Profile`, `SaveGame`, `Achievement`,
  `UserAchievement`, `World`, `WorldMember`. Migrations are committed; never edited after merge.

## 8. Multiplayer (`apps/game-server`)

- Colyseus rooms: `settlement` (Phase 1: one player, server-hosted simulation), then
  built-in lobby, `CoopSettlementRoom`, `CompetitiveWorldRoom`.
- Only `@colyseus/core`, `@colyseus/ws-transport` and `@colyseus/schema` are installed; the
  `colyseus` meta-package drags in optional integrations (PM2, auth, Redis) that are added
  individually when a phase needs them. `autoInstallPeers` is off for the same reason.
- Colyseus reflects any `Origin` in CORS by default; the server overrides
  `matchMaker.controller.getCorsHeaders` to allow only `CORS_ORIGINS`.
- The room instantiates the shared simulation and runs the tick loop server-side.
- Sync strategy: Colyseus Schema for room metadata (players, roles, ready state,
  permissions); simulation world state sent as compact deltas from the shared simulation
  (msgpack), batched to ~5 Hz, with interest management by viewport/territory in
  competitive mode. Rationale: mirroring the full simulation into Schema classes would
  duplicate the model. **To be validated by a spike at the start of Phase 10.**
- Reconnection via `allowReconnection` with a grace window, full snapshot on rejoin.
- Anti-cheat: commands only; server-side rule validation; per-client rate limits and
  sequence numbers; permission checks per role (owner, builder, explorer, military).
- Persistence: periodic room snapshots to PostgreSQL via `packages/db`.
- Scale-out: Redis presence/driver when more than one game-server process is needed.

### 8.1 Online arcade games (`apps/rooms`)

Chess, Carrom and Thunder Pinball use a much smaller server than Frontier: a Cloudflare
Worker with one Durable Object per player code. The object does not know the rules of any game. It seats two
players, gives every action a number, keeps the numbered list and sends it to both, so both
devices apply the same actions in the same order.

- **Protocol** — `packages/shared/src/rooms.ts`. `act` messages are recorded; `live` messages
  (where someone is aiming) are only passed on. An act sent with `reset` starts a new list:
  chess does this for each game, Carrom for each shot, because a shot carries the whole table.
- **Chat** — `say` messages share the acts' counter, so they are resent the same way, but have
  their own list: the last 50 lines are kept through rematches and reconnections and dropped
  when either player leaves.
- **Rules** — checked on both devices (`src/arcade/<game>/online.ts`). A chess move that is
  illegal or out of turn is ignored by both. In Carrom the shooter's device works out where
  every coin stops and sends that with the shot; the other device animates the same shot and
  ends on that result, so rounding differences between browsers cannot build up. A player who
  changes their own client can therefore cheat at Carrom; rooms are for friends. In pinball
  each player has a table of their own, so nothing has to match: a device records its score
  after every ball (a refreshed page plays the ball it was on again) and sends the positions
  of its balls about six times a second for the friend's small live view.
- **Connections** — `src/online/RoomClient.ts` reconnects by itself, asks for the entries it
  missed and resends actions the server had not recorded. A refreshed page returns to its seat.
- **Identity** — a random secret on the device proves that a code belongs to it. The server
  stores only a fingerprint of the secret. Empty rooms are cleared after 15 minutes.

## 9. Persistence summary

| Data                                | Where                                              |
| ----------------------------------- | -------------------------------------------------- |
| Offline single-player saves         | IndexedDB in the browser (autosave + manual slots) |
| Cloud saves (logged-in)             | PostgreSQL via API                                 |
| Multiplayer worlds                  | PostgreSQL snapshots written by game-server        |
| Settings                            | localStorage (synced to profile when logged in)    |
| Presence / room routing (scale-out) | Redis                                              |

## 10. Testing strategy

- **Vitest** unit tests for every simulation system, world generation (seed stability),
  game-data validation, save migrations.
- **Determinism tests**: replay a recorded command log from a seed; assert the state hash.
- **Simulation benchmarks**: headless `InlineHost` runs (e.g. 200 survivors × 10 game days)
  with a tick-time budget assertion in CI.
- **API integration tests** against a real PostgreSQL (docker-compose in dev, service
  container in CI).
- **Game-server tests** boot the real server on a free port and connect with the real
  `@colyseus/sdk` client (`@colyseus/testing` needs the heavy `@colyseus/tools`).
- **Playwright** e2e: menu flow, new game, world renders, simulation clock advances,
  build-and-produce happy path, save/load round trip.

## 11. Performance budgets

| Metric             | Target                                                                    |
| ------------------ | ------------------------------------------------------------------------- |
| Frame rate         | 60 FPS on a mid-range laptop iGPU at 1080p, 150 survivors / 400 buildings |
| Simulation tick    | < 4 ms average at 200 survivors (worker or server)                        |
| Draw calls         | < 300 in a typical view                                                   |
| Initial JS (menus) | < 300 KB gzip; game route lazy-loaded                                     |
| Network (co-op)    | < 20 KB/s per client in steady state                                      |

## 12. Deployment

- One Vercel project using [Services](https://vercel.com/docs/services) (Beta), defined in
  the root `vercel.json`:
  - `web` (`apps/web`, Vite static build) is public at `/`.
  - `api` (`apps/api`, NestJS as a function) is public at `/api`. Vercel keeps the
    original path and the API's global prefix is `api`, so routes match unchanged. The
    function entry is the default-exported request handler in `src/app.ts` (Vercel's
    NestJS builder only considers files that import `@nestjs/core`, and `vercel dev`
    ignores a configured entrypoint); `src/main.ts` stays the long-lived server entry. The
    service build compiles the API and its workspace packages (`tsc -b apps/api`). Needs
    `DATABASE_URL` (and `CORS_ORIGINS`) in the project's environment.
  - The client calls the API on its own origin in production builds (`VITE_API_URL` unset),
    so every preview deployment talks to its own API.
  - No service calls another server-side yet, so there are no bindings.
  - Locally, `pnpm build:packages && vercel dev` runs both services behind the same routes
    (`vercel dev` does not run service build commands, so workspace packages must be built).
- `apps/game-server` (Colyseus) is not a Vercel service: it needs long-lived WebSocket
  connections and in-memory rooms. It runs as a long-lived Node process (Dockerfile, any VM
  such as a Hostinger VPS) and the client finds it through `VITE_GAME_SERVER_URL`; without
  it, production builds run single-player only and never probe the visitor's machine.
- `pnpm build:e2e` builds the client wired to local services for the e2e tests.
- CI on GitHub Actions: typecheck, lint, unit tests, build, API integration, e2e smoke.

## 13. Decisions (ADR-lite)

| #   | Decision                                                   | Reason                                                          |
| --- | ---------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | pnpm workspace monorepo                                    | Shared simulation/protocol across browser, server, tests        |
| 2   | Pure deterministic simulation package with pluggable hosts | Offline SP + authoritative MP from one codebase                 |
| 3   | Offline SP runs the sim in a Web Worker                    | Keeps the render thread free; works without a server            |
| 4   | Integer milli-unit resources, seeded RNG streams           | Determinism, no float drift                                     |
| 5   | Custom deltas for world state, Schema for room metadata    | Avoid duplicating the model in Schema (pending Phase 10 spike)  |
| 6   | Asymmetric JWT signing                                     | Game server verifies without holding the signing secret         |
| 7   | Saves store overlay, not terrain                           | Small saves; terrain regenerates from seed                      |
| 8   | Prisma 7.x (stable), not 8.0 RC                            | Avoid release-candidate ORM in a long-lived project             |
| 9   | TypeScript 6.0, not 7.x                                    | typescript-eslint supports < 6.1; revisit when it supports 7    |
| 10  | Explicit `@Inject()` tokens in NestJS                      | DI works without decorator metadata (Vitest/oxc, any compiler)  |
| 11  | Time controls are simulation commands                      | Speed/pause stay authoritative and permission-checked in MP     |
| 12  | Clients regenerate the world from the seed, verify by hash | Tiny snapshots; a mismatched build fails loudly, not subtly     |
| 13  | World gen uses only exactly-rounded float ops              | `sqrt`/arithmetic agree across engines; `sin`/`exp` may not     |
| 14  | Economy runs on hour boundaries, modifiers are derived     | Cheap ticks, readable ledgers, no stale stored multipliers      |
| 15  | One placement validator shared by simulation and client    | The preview can never disagree with the authoritative verdict   |
| 16  | Construction cost paid upfront; sites need idle survivors  | Simple, legible economy until survivors become agents (Phase 5) |
| 17  | Routes as timed corner lists; position is a pure function  | Server checks arrival only; clients interpolate without traffic |
| 18  | A\* with a per-tick node budget, no flow fields yet        | Measured far inside the tick budget at 100+ survivors           |
| 19  | Labour delivered by present survivors drives production    | Distance, skill, morale and fatigue all matter through one path |

## 14. Technical risks

See `docs/ROADMAP.md` § Risks.
