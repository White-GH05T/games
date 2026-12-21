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

| #   | Phase              | Key deliverables                                                                                                                                                | Exit criteria                                                    |
| --- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Foundation ✅      | Monorepo, tooling, CI, web shell with Babylon iso camera, sim skeleton in a Worker, API + DB skeleton, Colyseus skeleton                                        | See Phase 1 below                                                |
| 2   | 3D environment ✅  | Seeded world gen (biomes, rivers, lakes, mountains, deposits, POIs), chunked terrain, instanced trees/rocks, water, day/night lighting, minimap                 | Same seed ⇒ same map (tested); 256×256 map at 60 FPS budget      |
| 3   | Core simulation ✅ | Calendar, resource definitions (all 14), stockpiles, capacity, production/consumption ledger, modifiers, HUD resource bar                                       | Ledger tests; HUD shows live sim values                          |
| 4   | Construction ✅    | Placement with grid/collision/terrain validation, rotation, construction sites, costs, progress, upgrades, health, maintenance, demolition                      | Build → construct → operate loop playable                        |
| 5   | Survivors ✅       | Survivor entities with full attribute set, needs, professions/skills/XP, job assignment, A*/flow-field navigation, animated characters, selection/inspect panel | 100 survivors self-organize; tick budget met                     |
| 6   | Survival ✅        | Agriculture (crops, irrigation, growth, harvest, husbandry, storage), seasons, weather affecting sim, health/disease/medicine, wildlife threats                 | Settlement can starve or thrive depending on choices             |
| 7   | Exploration ✅     | Fog of war, scouting, expeditions consuming supplies with risk outcomes, discoveries, territory expansion                                                       | Expedition loop playable and tested                              |
| 8   | Combat ✅          | Wildlife, bandits, factions, raids, walls/towers/guards/patrols, weapons, stat-based tactical resolution                                                        | Raids resolved purely by mechanics; balance tests                |
| 9   | Progression        | Auth (JWT, guest), research tree (4 ages), difficulty, save/load (local ✅ + cloud), autosave ✅, migrations, achievements, campaign goals                      | Save round-trip and migration tests; full Age 1→4 path reachable |
| 10  | Multiplayer        | Colyseus co-op rooms, lobby, invitations, roles/permissions, authoritative sim, delta sync, reconnection                                                        | 4-player co-op session over network; reconnection test           |
| 11  | Advanced MP        | Competitive worlds, territories, trading, alliances, diplomacy, configurable PvP                                                                                | Competitive session playable end to end                          |
| 12  | Polish & ship      | Art pass, audio, animation, performance tuning, accessibility, full e2e suite, Vercel + backend deployment                                                      | Production deployment live                                       |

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

## Phase 3 — Core simulation ✅ (complete)

### Delivered

- **Economy data** (`packages/game-data`, data version 3): starting-camp storage capacity per
  storage kind (stockpile, granary, warehouse, cistern), survivor needs (6 nutrition and 2
  water per survivor per day, eaten at 07:00, 12:00 and 19:00), heating fuels in order
  (fuel, then wood), and per-season spoilage multipliers and heating rates. Validation
  rejects unordered meal hours, unknown heating fuels and difficulty stockpiles that do not
  fit the camp's storage.
- **Stockpile** (`packages/simulation/src/economy`): every resource held as integer
  milli-units; capacity is shared by all resources of a storage kind; additions beyond the
  free capacity are lost and recorded as overflow; removals never go negative; non-integer
  amounts throw.
- **Ledger**: signed flows per resource per source (meals, heating, spoilage, overflow) and
  unmet needs (food in nutrition, water, heat), for today and yesterday, rolled at midnight.
- **Modifiers**: named multipliers derived from difficulty (production, consumption) and
  season (spoilage), never stored, omitted when neutral, listed in the UI.
- **Upkeep system**, on the hour: midnight spoilage (`floor(stock × rate × season factor)`);
  meals that eat the most perishable food first; water at meals; night-time heating from
  sunset to sunrise at the season's rate. Shortfalls are recorded and emitted as `shortage`
  events.
- **Protocol 3**: snapshots carry the economy; deltas carry it only when it changed. The
  state hash covers it.
- **HUD**: a resource bar with survivors, days of food, water and heating fuel left at the
  current rate (amber under 5 days, red under 2), and a chip per held, moving or
  primitive-age resource with today's net change. Each chip's tooltip shows the
  description, storage use, nutrition, spoilage, today's flows by source and yesterday's
  net. A ledger panel (L, or from the bar) shows every resource by source for today and
  yesterday, unmet needs, storage fill per kind and the modifiers in effect. Shortages
  raise one warning per need per day. The minimap moved to the bottom-left to make room.
- **Tests**: stockpile, ledger, modifiers, meals and eating order, the consumption modifier,
  heating order, midnight spoilage and ledger roll, shortages, delta behaviour, a
  season-long determinism check, data validation and HUD model tests; an e2e test that
  watches food fall at the midday meal and opens the ledger. 123 unit/integration + 7 e2e
  tests pass.

### Deviations from the plan

- **Nothing produces resources yet.** Gathering, harvesting nodes and production buildings
  arrive in Phases 4–5. Until then stocks only fall: on Normal the camp runs out of water in
  about 5 days and food in about 7. The ledger panel says so in the game.
- **Survivors are a head count**, not entities, until Phase 5. Heating is per camp, not
  per survivor or per building, until housing arrives in Phase 4.
- **Shortages have no consequences yet.** Hunger, thirst and cold feed health, morale and
  death once survivor needs arrive in Phases 5–6.
- **Days of supply ignore spoilage**, so perishable food lasts a little less than shown.

### Pending (moved to later phases)

- Storage buildings that add capacity, and production sources in the ledger (Phase 4–5).
- Trade value and markets (Phase 9).

## Phase 4 — Construction ✅ (complete)

### Delivered

- **Building data** (`packages/game-data`, data version 4): 13 buildings in five categories,
  each with a footprint, health, placement rules and up to five levels (name, cost,
  builder-hours, maximum builders, jobs, housing, storage per kind, daily upkeep and
  production). Shelter (lean-to → hut), woodcutter's hut (→ logging camp), quarry (→ stone
  quarry), forager's hut (→ foraging lodge), fishing hut, water collector (→ well house),
  clay digger, tool workshop, stockpile yard (→ timber yard), granary, cistern and
  storehouse, plus the survivor camp, which now owns the starting storage and 8 beds.
  Construction rules (working hours 07:00–18:00, maximum ground rise under a footprint,
  demolition refund, daily repair and decay, the health below which output falls) are data
  too. Validation checks that buildings have jobs exactly when they produce, that upgrades
  cost something, that water collectors must be built near water, and more.
- **Placement** (`buildings/placement.ts`): one validator shared by the simulation and the
  client preview. It checks the age, the map edge, other buildings, terrain (steep ground,
  water, mountains), standing trees and rocks, uneven ground, points of interest, distance
  to water where required, and that a gathering building has something to gather in range.
  Each failure has a plain-language reason. Quarter-turn rotation swaps the footprint.
- **Construction**: the cost (scaled by the difficulty's construction modifier) is paid when
  the order is given. Idle survivors build sites in order, up to each level's maximum
  builders, during working hours. A finished building takes on workers from the free
  survivors; it produces from the next hour.
- **Production**, hourly in working hours, scaled by the difficulty's production modifier and
  by condition: gathering buildings harvest the nearest nodes in range (nodes deplete; a
  felled tree frees its tile), water collectors draw water, the tool workshop turns wood and
  stone into tools. Output is limited by free storage, and the reason a building is idle
  (no workers, nothing left in range, missing materials, storage full) is shown.
- **Upgrades** keep the building working at its current level while the next is built.
- **Maintenance** at midnight: upkeep paid in full repairs a building by 10% of its full health;
  unpaid upkeep costs it 20%, and at zero it collapses. **Demolition** refunds unfinished
  construction in full and half of what completed levels cost.
- **Storage** capacity is the sum of finished buildings' storage.
- **Protocol 4**: commands `placeBuilding`, `upgradeBuilding`, `demolishBuilding`,
  `setWorkers`; snapshots carry buildings, harvested node amounts and the age; deltas carry
  buildings when they change and only the nodes that changed. Events: construction
  completed, building collapsed, maintenance unpaid, node depleted. New ledger sources:
  production, crafting, construction, maintenance, demolition.
- **Client**: procedural low-poly models for every building and level, construction sites
  in three visible stages, scaffolding on upgrades, a marker over buildings that need
  attention; depleted nodes and nodes under buildings are hidden. A build menu (B) with
  costs against the stockpile; placement mode with a green/red preview of the model and
  footprint, the reason a site is refused, R to rotate, Shift+click to place several, and
  Esc or right-click to cancel. A building panel with status and what to do about it,
  condition, construction progress and builders, workers (+/−), what the level does, the
  upgrade and its cost, and demolition with confirmation. The resource bar shows idle
  survivors and beds; notifications report completions, collapses and unpaid upkeep.
- **Tests**: placement problems, rotation, costs, builders and working hours, capacity,
  harvesting and depletion, collecting, crafting, storage limits, the production modifier,
  worker assignment, upgrades, demolition refunds, decay and collapse, repairs, determinism;
  client placement checks agree with the simulation's; HUD and model tests; an e2e test
  that places a woodcutter, watches it built and puts it to work.

### Deviations from the plan

- **Survivors are still a head count** until Phase 5: builders and workers are numbers, not
  walking characters, so distance to a site does not matter yet. Beds are shown but have no
  effect until population and morale arrive in Phase 5.
- **Building health only falls through missed upkeep.** Damage from fire, weather and raids
  comes with those systems (Phases 6 and 8).
- **Farms, hospitals, research buildings, markets and defences** are not in the build menu:
  they need agriculture and medicine (Phase 6), defence (Phase 8), research (Phase 9) and
  trade (Phase 11). They will be added as data with those systems.
- **Picking uses the occupancy grid** (the tile under the pointer), not mesh bounds; a tall
  building is selected by clicking its footprint.

### Pending (moved to later phases)

- Builders and workers walking to their jobs, and per-survivor job choice (Phase 5).
- Tool wear for gathering buildings beyond their daily upkeep, and per-profession output
  (Phase 5).
- Moving a building, repairing on demand, and building damage from threats (Phase 8).

## Phase 5 — Survivors ✅ (complete)

### Delivered

- **Survivor data** (`packages/game-data`, data version 5): seven skills, nine professions
  (each production building names the profession it employs), and a survivors block with
  names, ages, skill levels and their work-speed bonus, walking speed, the need rates,
  thresholds, meal times and bedtimes, mood effects, immigration rules and the pathfinding
  budget. Validation checks that every job has a trade, that builders train construction,
  that survivors are awake through working hours, and more.
- **Survivors** (`packages/simulation/src/survivors`): every survivor has a unique id, name,
  age, health, hunger, thirst, energy, happiness, morale, profession, experience per skill,
  current task, job, home and route. Skill levels come from hours of practice; work speed
  combines skill, morale and tiredness.
- **Job assignment** (`jobs.ts`): stable assignments; food and water buildings are staffed
  first; each opening goes to the survivor with the most practice in that trade; whoever is
  left builds sites in order, the best builders first. The player sets how many workers a
  building wants (`setWorkers` now sets a target); assignment fills it as people are free.
  Homes are handed out from buildings with free beds.
- **Daily routine**: work 07:00–18:00 at the job or site, home in the evening, asleep from
  21:00 to 06:00; the exhausted rest. Labour is real: a building produces from the
  worker-hours of survivors standing at it, and a site is built by the builder-hours of
  builders present. Gatherers walk to the trees, bushes or rocks they harvest; fishers work
  from the hut.
- **Navigation** (`navigation.ts`): a cost grid from terrain and buildings (camp and
  stockpile yard can be walked through, other buildings cannot, water cannot), and A* with
  an octile heuristic, no corner cutting, goal rectangles and its own binary heap. Searches
  share a per-tick node budget, so a burst of requests is spread over ticks. A route is a
  list of corners with arrival times: position is a pure function of the tick, so the
  server only checks arrival and the client interpolates smoothly between deltas.
  Unreachable workplaces are flagged and the building says so.
- **Needs**: hunger and thirst rise every hour; meals at 07:00, 12:00 and 19:00 relieve them
  in proportion to the rations available. Energy falls with work and walking and recovers
  with rest and sleep (better in a bed). Severe hunger or thirst and cold nights (worse
  without a bed) cost health; the well fed heal. Survivors die of starvation, dehydration or
  exposure, and the settlement mourns.
- **Mood**: happiness moves towards a target set by beds, food, water, rest, warmth, health
  and employment; morale follows happiness, less grief. Morale changes work speed.
- **Newcomers**: at midday, a settlement with free beds, three days of food and water and
  good morale attracts one or two survivors, who walk in from the edge of the clearing.
- **Regrowth**: berry bushes and fish shoals recover a little each day.
- **Protocol 5**: snapshots carry survivors; deltas carry changed survivors and the ids of
  those who died. Events: survivor died, survivors arrived.
- **Client**: animated low-poly figures (one thin-instanced mesh per body part, shirts in the
  colour of the profession) that walk, chop, build, stand and sleep, and face the way they
  last walked; people with an indoor home disappear inside at night. Click a survivor to
  select it (a ring marks it); the survivor panel shows the task, destination, needs,
  skills, job and home. The population list (P) shows everyone with their job and needs.
  The building panel names its workers and builders and sets the number wanted. The
  resource bar shows morale; notifications report deaths and arrivals.
- **Tests**: navigation (costs, walls, water, corners, budgets), routines, labour, needs,
  death, newcomers, homelessness, regrowth, determinism; a hundred survivors with eight
  buildings self-organize (staffed, building, fed, alive) within the tick budget (mean
  < 4 ms per tick asserted; measured about 0.01 ms mean, 5 ms worst); HUD model tests; an e2e
  test that opens the population list and inspects a survivor.

### Deviations from the plan

- **No flow fields yet.** A* with a shared budget handles 100+ survivors well inside the tick
  budget, so flow fields and hierarchical paths wait until larger maps or crowds need them.
- **Meals are eaten wherever the survivor is**: no walking to a kitchen, and no hauling of
  goods between buildings; production goes straight into shared storage.
- **Routes are fixed when planned**: a building placed across a route mid-walk is walked
  through until the next route.
- **Gathering takes from the nearest nodes in range**, as in Phase 4, not exactly from the
  node a worker stands at; workers spread over the nearest few so it looks right.
- **Survivors are objects in a list**, not struct-of-arrays stores: at the population sizes
  tested this costs nothing measurable.
- **Characters are procedural**, not a skinned base model; poses are computed per frame.
- **Regrowth** of berries and fish was added for balance, and the starting-survivor limit was
  raised to 200 for tests and benchmarks.

### Pending (moved to later phases)

- ~~Medicine, disease and injuries; food types and diet quality~~ (delivered in 6c).
- Ageing, births and family ties (Phase 9 or later).
- Manual job assignment of a named survivor, priorities between buildings (Phase 12 polish).
- Hauling and carriers between storage buildings (later, if storage becomes local).
- Tool wear for gathering buildings beyond their daily upkeep (Phase 6).

## Phase 6 — Survival ✅ (complete)

Built in four parts, each shipped when complete: **6a weather and seasons ✅**, **6b farming
and husbandry ✅**, **6c health and medicine ✅**, **6d wildlife threats ✅**.

### Delivered so far (6a — weather and seasons)

- **Weather data** (`packages/game-data`, data version 6): nine kinds of weather (clear,
  overcast, fog, rain, storm, heatwave, snow, blizzard, cold snap), each with a temperature
  offset, spell length, effects on work speed, walking speed, crop growth (used from 6b),
  water collection, spoilage, building wear and mood, a warning flag and visual settings;
  per-season weights; the daily temperature swing. Heating is now by temperature
  (`comfortC`, `fuelPerDegreeHour`), with an exposure threshold for bitter cold.
- **Simulation** (`weather/`, `weatherSystem`): weather comes in spells drawn on the hour
  from the season's weights with its own RNG stream; the end of a spell is never sent to
  clients. Temperature is a pure function of the tick and the weather (season base, weather
  offset, warmest at 15:00 and coldest at 05:00), using only exactly-rounded arithmetic.
- **Effects**: night heating burns fuel in proportion to how far the temperature is below
  comfort, so winter nights and cold snaps cost far more than spring; survivors work and walk
  slower in rain, snow, fog, heatwaves and storms; storms and blizzards wear buildings down
  (never below 1 health); rain fills water collectors and frost slows them; heatwaves speed
  spoilage (a weather modifier in the ledger); bad weather lowers happiness; below the
  exposure threshold anyone outdoors loses health even by day, and idle survivors stay in.
- **Protocol 6**: snapshots carry the weather; deltas carry it when it changes. Event:
  weather changed.
- **Client**: rain, snow, cloud cover, fog and lightning (particles in a box that follows the
  camera, eased between kinds; fewer particles on low quality); the weather and temperature
  beside the clock; warnings for storms, heatwaves, blizzards and cold snaps; the heat
  outlook and ledger modifiers follow the current weather.
- **Tests**: temperature curve and seasons, heating by temperature, spells per season and
  determinism, storm wear, slower work and walking, exposure in bitter cold; e2e checks the
  weather readout.

### Delivered so far (6b — farming and husbandry)

- **Data** (data version 7): crops (wheat for grain, vegetables) with grow time, yield per
  tile, planting and harvest labour, sowing seasons, a frost-kill temperature and colours;
  farming rules (minimum soil fertility, yield across fertility, ripe-crop loss per day);
  two new buildings in a new Farming category: the **crop field** (4×4, walkable; upgrades
  to an irrigated field with a wider irrigation reach) and the **sheep pen** (upgrades to a
  sheepfold); farming and herding skills and the farmer and herder professions. Validation
  checks crops yield food, herds feed on food and start within capacity, and every level of
  a farm building keeps the same production type.
- **Fields**: soil fertility and irrigation (water within reach) are measured when the field
  is built; fields cannot be placed on soil too poor to farm. A field goes fallow → planting
  (farmers' labour) → growing (hourly, faster with irrigation, good weather and farmers
  tending it) → ripe → harvest (labour, into storage) → fallow. Yield depends on fertility,
  difficulty and condition. Frost below a crop's threshold kills it; ripe crops left in the
  field rot a little each day. Crops are sown only in their seasons, so winter food must be
  stored.
- **Herds**: a pen starts with two animals. Herders' care is counted through the day; at
  midnight the herd eats from storage (ledger source "Livestock feed"), gives wool (clothing)
  in proportion to care, may breed when fed and cared for (its own RNG stream), loses an
  animal when hungry, and surplus beyond capacity is slaughtered for meat.
- **Protocol 7**: `setCrop` command (refused while a crop is in the ground); building views
  carry field and herd state. Events: harvest completed, crop failed.
- **Client**: field model (soil, furrows, crops coloured from young to ripe, ditches when
  irrigated) and pen model (fence, shelter, trough, one sheep per animal); field panel with
  crop choice, stage and progress, fertility and irrigation; herd panel with animals,
  feeding and care; harvest and frost notifications; poor-soil placement hint.
- **Tests**: poor soil, a full sow-to-harvest cycle, irrigation and tending speeding growth,
  frost, crop-change rules, a herd breeding to capacity and being slaughtered, a starving
  herd dwindling; e2e counts the new skills.
- **Deviations**: farming is available from the primitive age (research arrives in Phase 9),
  so grain and vegetables now unlock in the primitive age; herds feed straight from shared
  storage, with no hauling.

### Delivered so far (6c — health, disease and medicine)

- **Data** (data version 10): three illnesses (chill, fever, flux), each with a daily chance,
  seasonal multipliers, risk multipliers for cold, hunger, thirst, exhaustion, sleeping rough
  and a poor diet, contagion per sick contact, a course in days, harm per hour, work speed
  while ill (0 keeps the survivor in bed) and mood; work injuries per hour of risky work
  (woodcutting, quarrying, building), more likely in weather that slows work; diet rules
  (mood per extra kind of food, what counts as a poor diet); bed rest speed. A new Health
  category with the **herbalist's hut** (collects medicine; upgrades to an apothecary) and
  the **healer's hut** (beds for patients; upgrades to an infirmary); the medicine skill and
  the herbalist and healer professions.
- **Illness** is rolled hourly for every healthy survivor (its own RNG stream): the daily
  chance spread over 24 hours, multiplied by the season and by every risk that applies,
  plus contagion from each sick person sharing their home, workplace or building site.
  Illness harms health every hour, stops healing, lowers mood and slows work (fever and
  flux keep people in bed). It runs its course faster in bed; death names the illness.
- **Injuries**: an hour of felling, quarrying or building carries a small chance of an
  accident (×2.5 in storms and other bad weather): health lost at once and days in bed.
- **Care**: survivors too ill or hurt to work get a bed in a healer's hut that has a healer
  who is well. A healer cuts illness's harm to a quarter; with medicine (half a unit per
  patient a day, ledger source "Treating the sick") patients recover twice as fast. Patients
  stay in the hut day and night and return to work when well.
- **Diet**: meals now take an equal share of every food in store, then the rest in eating
  order. The kinds eaten in a day set the next day's diet: each kind beyond the first lifts
  happiness, and a one-food diet raises the chance of illness.
- **Save version 3** (migration: everyone well, medicine skill unpractised, diet reset);
  **protocol 10**: survivor views carry their condition and healer's hut. Events: fell ill
  (with whether it was caught), injured, recovered.
- **Client**: the survivor panel shows the illness or injury, days left and what would help;
  the population list counts the ill and injured and marks them; the healer's hut panel lists
  patients and medicine; notifications for the first case of an illness each day, outbreaks
  (three cases in a day), injuries and deaths by illness or injury; models for both huts.
- **Tests**: illness striking and passing, the bedridden staying off work, risk multipliers,
  contagion, death by illness, injuries at work, patients assigned and recovering faster
  with less harm while using medicine, diet variety, the save migration; HUD model tests.
- **Deviations**: medicine is available from the primitive age (research arrives in Phase 9);
  care needs a healer employed at the hut but not physically present, so patients are looked
  after through the night.

### Delivered so far (6d — wildlife threats)

- **Data** (data version 11): wolf rules — pack size, how near a den must be to the camp
  to threaten it, how far from its den a pack hunts, the chance per hour that a den's pack
  sets out (×4 at night; ×3 in winter, less in spring and summer), walking speed, rest after
  a hunt, give-up time, strike range, and what a strike does (health lost and days in bed
  for a survivor, animals taken from a pen). Buildings may have a **ward**: the tiles around
  them wolves keep away from. The camp fire wards 6 tiles. New Defence category with the
  **watchfire** (1×1, burns a unit of wood a day, wards 9 tiles; upgrades to a beacon, 14).
- **Simulation** (`wildlife/wolves.ts`, `wildlifeSystem`, its own RNG stream): on the hour,
  a den near the settlement whose pack is home and rested may send it out — only when there
  is prey in its hunting grounds: someone out in the open (not in a bed or a healer's care,
  and beyond every ward), else a pen with animals beyond every ward. The pack paths through
  the same navigation grid as survivors, re-planning every ten game minutes to follow
  people. Close enough, it strikes: a survivor is mauled (health lost, days in bed, sent
  home at once; death is reported as killed by wolves) or animals are taken. It then goes
  home and vanishes. Prey reaching safety, a pack straying into a ward or a hunt dragging
  on sends it home empty-handed.
- **Save version 5** (migration: no packs out); **protocol 12**: snapshots carry packs,
  deltas carry them when any appears, changes course or leaves. Events: wolves sighted,
  wolf attack (on a survivor or a herd), wolves driven off.
- **Client**: wolves drawn as a trotting pack following its route (one thin-instanced mesh);
  notifications when a pack sets out, strikes or is driven off, and for deaths; watchfire
  and beacon models; ward reach in the building's description; the wolf den's description
  explains the threat.
- **Tests**: a pack hunting a stray survivor, mauling them and going home; a ward keeping
  a pack from setting out; wolves raiding an unguarded pen; distant dens staying quiet; the
  save migration.
- **Deviations**: survivors do not see or flee from wolves, and nobody fights back — guards,
  weapons and hunting wolves down belong to Phase 8 (combat). Watchfires ward as long as
  they stand; unpaid wood wears them down like any other upkeep.

### Phase 6 exit criteria

A settlement can starve or thrive on its choices: food runs short without farms and stored
food for winter; cold, hunger and a poor diet bring illness, and the sick need healers and
medicine; work far from the fires invites wolves. Each part has simulation tests, and the
whole loop runs in the browser.

## Phase 7 — Exploration ✅ (complete)

Built in four parts: 7a fog of war and scouting; 7b expeditions with supplies and risky
outcomes; 7c discoveries at points of interest; 7d territory and outposts. All four are
done.

### Delivered so far (7a — fog of war and scouting)

- **Data** (data version 12): an exploration block — the radius known around the camp at
  founding (18 tiles), how far survivors see (6), how far scouts see (10), how far buildings
  see by default (4 beyond their footprint), the search limit for scouts' paths and how
  often sight is updated. Buildings may set their own **sight**: the camp sees 12, a
  watchfire 10, a beacon 16.
- **Simulation** (`exploration/fog.ts`, `explorationSystem` after survivors): the explored
  tiles are a bitset in the state. Every few ticks the fog lifts around every survivor
  (farther around scouts); when buildings are added, upgraded or removed, around every
  building. Once seen, land stays explored. Points of interest coming out of the fog are
  reported. Nothing may be built on unexplored land (a new placement rule, also shown in
  the client's preview and overlay).
- **Scouting**: the new `scout` command sends a survivor to any tile they can walk to
  (open water and sheer rock are refused); `recallScout` calls them back. Scouts leave
  their job or site, walk there day by day, camp wherever night finds them (sleeping rough,
  out in the open, where wolves can reach them), look around on arrival and go back to
  their usual day. Exhaustion, illness or injury makes them turn back, as does finding no
  way there.
- **Save version 6** (migration: the fog starts with the land about the camp, buildings and
  survivors explored; nobody out scouting); **protocol 13**: snapshots carry the explored
  bitset, deltas the tiles explored since the last one. Events: point of interest sighted,
  scout arrived, scout turned back.
- **Client**: unexplored land is drawn dark with a soft edge one tile wide; trees, rocks,
  water and points of interest on it stay hidden, and so do wolves unless someone can see
  them right now. The minimap is fogged the same way. The tile inspector says when land is
  unexplored. The survivor panel has **Send scouting…** (then click a spot, even in the
  dark) and **Call back**; a scout's task names the direction they went ("Scouting the land
  to the north-east") or that they are camping out. Notifications for sightings, arrivals
  and scouts turning back.
- **Fixed on the way**: resource nodes were uploaded as a static GPU buffer, which ignores
  later updates, so trees and rocks harvested out or built over during play stayed on
  screen; the buffer is now updatable.
- **Tests**: the starting fog, the unexplored placement rule, sight around survivors, a
  scouting trip from order to arrival, camping overnight, recalling, refusing unreachable
  spots, sightings of points of interest, saving mid-trip, the save migration; client fog
  model, fog shading and scouting descriptions; an end-to-end test that scouts a spot in
  the dark and finds it explored.
- **Deviations**: sight ignores hills and forests (no line of sight yet). Scouts carry no
  supplies of their own: they eat from the stores at mealtimes wherever they are.
  Supplies, risk and rewards come with expeditions (7b) and discoveries (7c).

### Delivered so far (7b — expeditions)

- **Data** (data version 13): four lands beyond the valley — the river meadows (a day away,
  safe: forage, vegetables, herbs), the old quarry (1½ days, risky: stone, iron, tools),
  the far woods (2 days, risky: meat, fuel, clothing, herbs) and the empty town (2 days,
  dangerous: tools, clothing, medicine, iron, steel). Each sets travel and search days, a
  daily danger, the skill that helps there and what may be found. Shared rules: up to 5 in
  a party and 2 parties away, 1–20 days of rations, how much each member carries home,
  seasonal danger (winter doubles it), how much skill and numbers make the road safer,
  weighted mishaps (injury, illness, lost rations, an attack, a delay), harm from going
  hungry or thirsty, the health at which a party turns back, and the morale and practice a
  journey gives.
- **Simulation**: `launchExpedition` checks the party (fit, not everyone, not too many),
  the rations (at least enough to get there and back) and the stores, packs a meal's mix
  of foods and water, and takes the members out of the settlement. Once a day away the
  party eats from its rations (short rations harm health), illnesses and injuries run
  their course, something may go wrong, a searching party finds goods (more with a
  skilled member, up to what they can carry), and anyone whose health runs out dies on the
  road. The party turns back when someone is badly hurt or its rations would not last
  another day's search and the way home; `recallExpedition` turns it back by hand. Coming
  home, members rejoin the settlement with practice in the destination's skill (and
  morale after a good journey); the haul and uneaten rations go into the stores. A party
  whose members all die is lost.
- **Save version 7** (migration: nobody away); **protocol 14**: snapshots and deltas carry
  the expeditions. Events: departed, arrived, mishap, turned back, returned (with the
  outcome — success, cut short or with losses — who was lost and the haul) and lost.
  Survivors who die away report as `survivorDied` with the cause.
- **Client**: an Expeditions panel (X, or from the resource bar, which shows how many are
  away): parties away with where they are, when they are expected back, days of rations,
  each member's health and condition, what they carry and a log of the journey, with
  **Call back**; and a planner — destination cards with distance and danger, a party list
  ordered by the destination's skill (the ill and injured cannot go), a rations stepper
  with the food and water it costs and how much searching it allows, and **Set out**.
  Notifications for setting out, arriving, mishaps, turning back, coming home and losses.
  The ledger shows the `expeditions` flow.
- **Tests**: a full journey (rations packed, members away, arrival, homecoming with finds
  and practice), the launch rules, stores too low, calling back, turning back on short
  rations and when hurt, a lost expedition, saving on the road, the save migration; the
  client expedition model; an end-to-end test that plans a party, sees it leave and calls
  it home.
- **Deviations**: expeditions travel beyond the map, so they are not drawn on it. Danger
  does not follow the valley's weather, only the season.

### Delivered so far (7c — discoveries at sites)

- **Data** (data version 14): site definitions per kind of point of interest (validation
  refuses dangerous kinds, which Phase 8 deals with). Ruins take about 20 hours of one
  person's work, train crafting, can hurt searchers (1% an hour) and hold one of seven
  weighted findings: salvage (wood, stone), a toolmaker's chest (tools, iron), a sealed
  seed store (grain, vegetables), an apothecary's cupboard (medicine, clothing), people
  hiding there who join, an old map that shows the two nearest unexplored places, or
  nothing.
- **Simulation**: the `searchSite` command sends a survivor to a ruin that has been found
  and not yet searched; they walk there like a scout, search through the daylight, camp
  on the site at night and give up if hurt, ill or exhausted (`recallScout` calls them
  off). Several people sent to one ruin share the work. When it is done the finding is
  rolled: goods go into the stores (more with a skilled searcher), newcomers join at the
  site and walk home, a map lifts the fog around other places. Each site is searched once.
- **Save version 8** (migration: nothing searched, nobody searching); **protocol 15**:
  snapshots and deltas carry the sites (progress and finding). Event: site searched, with
  the finding, goods, who joined and the places a map showed.
- **Client**: while sending a scout, clicking a ruin you have found sends them to search it
  (the hint says so). The tile inspector shows a ruin's state — not yet searched and the
  work it takes, the share done, or what it held. Searchers' tasks read "On the way to
  search the abandoned settlement", "Searching …" and "Camping out for the night"; Call
  back works for them. Searched ruins are faded on the minimap. A notification tells what
  was found. The ledger shows the `discoveries` flow.
- **Tests**: refusing unfound, dangerous and unknown places; a search from order to
  finding and refusing a second search; progress and camping overnight; calling off; each
  kind of finding (goods, people, a map); an injury ending a search; saving mid-search;
  the save migration; the client site model and task descriptions. Checked in the browser
  on a save with one ruin searched and one under way.
- **Deviations**: no end-to-end test drives a search, because ruins lie in the fog far
  from the camp and clicking one on the 3D map is not reliable in CI. The 3D ruin models do
  not change once searched (the minimap marks them).

### Delivered so far (7d — territory and outposts)

- **Data** (data version 15): buildings may **claim** land, a radius from the centre of
  their footprint. The camp claims 20 tiles (validation requires it to claim, and an
  upgrade may not claim less). A new **Outpost** (Territory category: 30 wood, 10 stone, 16
  builder-hours; upkeep half a wood a day) claims 12 tiles, sees 8, keeps wolves 5 tiles
  away and stores 40 in its yard; upgraded to a **Stockade** (40 wood, 25 stone, 2 tools)
  it claims 16, sees 12, keeps wolves 7 away and stores 80.
- **Simulation**: the settlement's territory is the land its finished buildings claim.
  Nothing new may be built outside it (a new placement rule, which moving exhausted
  gatherers also obeys). An outpost claims nothing while going up; once finished, the
  territory grows around it, so outposts at the edge carry it outwards step by step.
  Taking one down gives the land up again (buildings already standing there stay). A
  `territoryChanged` event reports each change. The territory is worked out from the
  buildings, so **saves are unchanged** (still version 8); **protocol 16** for the new
  building and event.
- **Client**: a golden band marks the territory's border on the land, brighter while a
  building is being placed; the minimap draws it too. Placement previews and the green
  "fits here" tiles stop at the border, with the reason "This land is outside your
  territory. Build an outpost near here to claim it." The tile inspector says whether a
  tile is yours. Building details list the land a level claims. A lookout tower with a
  banner and a fire stands for the outpost; the stockade raises it and rings it with
  stakes. Notifications when the territory grows or shrinks.
- **Tests**: the camp's starting land, refusing to build beyond it, an outpost claiming
  land only once finished and the new land being buildable, a stockade claiming more,
  demolition giving land up, territory after saving and loading (with no false report),
  the border; validation of claims; the client agreeing with the simulation at the border,
  claim descriptions and the border bands; end-to-end checks that land by the camp is
  yours and that the build menu offers the outpost. Checked in the browser on a save with
  a finished outpost.
- **Deviations**: territory has no effect yet beyond where you may build and what outposts
  see and guard. Competing claims between players come with Phase 11.

### Phase 7 exit criteria

Survivors push back the fog by scouting, parties travel beyond the valley on rations and
come back with goods or losses, ruins give up what they hold, and outposts carry the
settlement's land outwards. Each part has simulation tests, and the expedition loop runs
in the browser end to end.

## Phase 8 — Combat ✅ (complete)

Built in four parts: 8a bandit raids and fighting; 8b walls and watchtowers; 8c guards
and arms; 8d clearing threats. All four are done.

### Delivered so far (8a — bandit raids)

- **Data** (data version 16): a combat block. Raids: bandit camps within 140 tiles raid
  from day 8 once the settlement has 10 people, with a 12% chance a day (twice as likely at
  night) and 6 days' rest between raids; bands of 3–5, one more for every 5 survivors
  beyond 10, scaled by the difficulty's threat strength; how fast they march, when they are
  seen (26 tiles from the camp), how close they must get to loot (3), what each carries (20
  units, food first, then tools, medicine, clothing and metal), when they give up, a
  raider's health, aim and blows, and when the band breaks (half fallen). Fighting:
  10-minute rounds, how close fighters must be, where defenders gather, who is fit to
  fight (health 40 or more), defenders' aim and blows, and the wounds that take them out.
- **Simulation** (`combat/raids.ts`, a combat system after wildlife): on the hour a rested
  bandit camp may send a band, which marches on the camp. Once it is seen, everyone fit to
  fight (not ill, wounded, worn out or in care; scouts and searchers away stay away) drops
  what they are doing, day or night, and gathers between the band and the camp; when the
  two meet, the band halts and they fight in rounds, everyone closing in. Blows are rolled
  on the `combat` stream: defenders' blows weaken with their health, raiders fall one by
  one, and a band that has lost half its number runs. Defenders who are hurt badly leave
  the fight wounded for days; those killed are mourned. A band that reaches the camp
  unopposed takes what it can carry (ledger source `raids`) and runs; one that marches too
  long gives up.
- **Save version 9** (migration: no band out, every camp rested); **protocol 17**:
  snapshots and deltas carry the bands. Events: raiders sighted, raid ended (driven off,
  looted or given up, with how many fell and what was taken); deaths report the raiders.
- **Client**: raiders in dark red cloaks with spears march across the land (hidden in the
  fog like wolves); defenders read "Standing against the raiders". Notifications when a
  band is seen and when it is driven off or loots the stores (with what it took). The
  ledger shows what raiders took.
- **Tests**: bands setting out only from a settlement worth robbing; being seen, met and
  beaten off with nothing taken and everyone back to their day; looting when no one can
  fight, in the order raiders prize goods; a band too strong wounding and killing its
  defenders; giving up a long march; saving mid-raid; the save migration; the defenders'
  task text. Checked in the browser on a save with a fight under way.
- **Deviations**: raiders do not yet attack buildings or people out working on their own;
  they come for the stores. Defenders fight bare-handed until arms (8c).

### Delivered so far (8b — walls and watchtowers)

- **Data** (data version 17): three defence buildings. The **palisade** (one tile of
  sharpened stakes, 3 wood; upgrades to a **stone wall** that shrugs off 60% of blows)
  and the **gate** (8 wood; a **braced gate** shrugs off 50%) are barriers: survivors walk
  round palisades and through gates, but raiders can cross neither. The **watchtower** (2×2,
  35 wood and 10 stone; upgrades to a **stone tower**) sees 14 tiles and has a crew of 2
  who shoot at raiders 9 tiles away (3 at 12 tiles for the stone tower). Raiders' blows on
  walls, and how long a way round they will take before breaking through (20 tiles),
  are in the combat block.
- **Simulation**: bands plan their march over a "siege" view of the ground where walls
  and gates cost as much to cross as a 20-tile detour and cannot be cut past diagonally;
  their route stops at the first wall in the way and they hack at it each round (blows
  less its armour) until it falls (`wallBreached`; the building is gone), then march on.
  They plan again whenever walls go up or come down. A band is now also seen when it
  comes within a watchtower's sight. While raiders are about, every finished tower keeps a
  crew (the nearest fit survivors, kept until they are hurt or the band is gone) who climb
  it instead of joining the fight below; each round each crew member shoots at the
  nearest band in range. A band beaten by tower fire breaks and runs like any other.
- **Save version 10** (migration: bands out make for no wall and plan again; no tower is
  manned); **protocol 18**. Raiders have a new stage, `breaching`.
- **Client**: models for the palisade (packed stakes that join into a wall), stone wall,
  gate, braced gate, watchtower and stone tower. Walls and gates stay in placement mode
  after each tile, so a wall goes up click by click; the hint says to close the ring.
  Building cards say "Raiders must break through it" (with armour) and what a tower's crew
  can reach. Tower crews read "Manning the watchtower". A notification when raiders break
  through a wall or gate.
- **Tests**: a band hacking through a walled ring (a wall comes down, it then loots, and
  later than without walls); tower crews shooting a band at the walls until it runs, with
  no wall lost and no one hurt, then coming down; the version 9 save migration; the wall
  and tower descriptions; data checks (armour only on barriers, towers not walkable).
  Checked in the browser on a save with a band at a ring of palisade and stone wall.
- **Deviations**: raiders only break walls and gates, not other buildings in their way
  (they walk round those). Tower crews are whoever is nearest and fit; trained guards
  come in 8c.

### Delivered so far (8c — guards and arms)

- **Data** (data version 18): a **combat** skill and the **guard** trade; the
  **guardhouse** (2×2, 30 wood and 15 stone, 2 guards; upgrades to **barracks** with 4),
  whose work is a new production type, `drill`, that makes nothing but trains combat. The
  combat block gains what each combat level adds (+2% to aim and +4% to blows per level
  above the first), how much more a round of real fighting teaches than drill (3×), and a
  list of **arms** taken from the stores, best first: steel blades, iron spears, then axes
  and picks (one tool each). Each adds to aim and blows and has a small chance a round to
  break. Validation: guards work exactly where they drill; no resource arms twice.
- **Simulation**: each fighting round the defenders are handed the best arms the stores
  can provide one each (no new resource; a weapon that breaks is used up, ledger source
  `arms`); their aim and blows grow with their combat level, and every round fought
  trains them. Tower crews' shots grow with skill too, and guards are posted to the
  watchtowers before anyone else. Guards drill through their working hours, training
  combat as other trades train theirs.
- **Save version 11** (migration: no one has any combat practice); **protocol 19**.
- **Client**: a guardhouse model (spear rack and straw target; the barracks is a longer
  hall with a banner); building cards explain drill; the "raiders sighted" notification
  says which arms the stores hold (or that there are none); the ledger shows arms broken
  in fighting; the new skill and trade show wherever skills and trades are listed.
- **Tests**: defenders arming themselves from the stores and losing blades that break,
  and practising combat; armed, skilled defenders beating a band off sooner; guards
  posted to the watchtowers first; guards training at their drill; the version 10 save
  migration; the arms notification; the guardhouse descriptions and data checks. One
  injury test now looks across three settlements, since the new skill changes how
  survivors are rolled and a single seed's luck is not a test.
- **Deviations**: arms are not made: they are what tools, iron and steel the stores
  already hold. Guards do not patrol; they drill until raiders come.

### Delivered so far (8d — clearing threats)

- **Data** (data version 19): an assault block: the largest party (12), how close fighters
  must get to a lair to fight (2.5 tiles), and for wolf dens and bandit camps who holds
  them (4–6 wolves, 5–8 bandits, before the difficulty's threat strength), their health,
  aim and blows, and the spoils found once cleared (meat and hides at a den; food, tools,
  iron, medicine and clothing at a camp).
- **Simulation** (`combat/assaults.ts`): a new command, `clearThreat`, sends up to the
  chosen number of fighters to a wolf den or bandit camp that has been found and not
  cleared: guards first, then the most practised in combat, all fit to fight and at home.
  `recallAssault` calls a party back. The party marches on the lair day and night (task
  `fighting` once there; a new `assault` goal); members too hurt to fight drop out and go
  home. Holders are rolled when the party sets out and fight back in the same rounds as
  raids (arms, skill and practice apply; wolves wound as wolves). Once half the holders
  fall the rest scatter: the lair is **cleared for good** — no more raids or wolf packs
  come from it (any pack out from a cleared den is gone) and the spoils go to the stores
  (ledger source `spoils`). A party with no one left fit to fight is beaten; called back,
  it simply goes home. Tower crews and the rally at home leave party members alone.
- **Save version 12** (migration: no party out, nothing cleared); **protocol 20**
  (commands `clearThreat`, `recallAssault`; snapshots and deltas carry parties and the
  cleared lairs). Event `assaultEnded` (cleared, beaten or recalled, with how many set out,
  how many were lost and what was carried home).
- **Client**: the tile inspector on a wolf den or bandit camp shows who holds it and a
  stepper to choose how many fighters to send ("Send to clear it"); while a party is out
  it says whether they are marching or fighting and how many foes still stand, with "Call
  them back". Cleared lairs vanish from the map, are drawn faded on the minimap and read
  "Cleared: nothing comes from here any more". Party members read "Marching on the bandit
  camp" / "Fighting at the wolf den". Notifications when a lair is cleared (with the
  spoils), when an attack fails, and when a party comes home. The ledger shows spoils.
- **Tests**: clearing a bandit camp (party marches, fights, clears it, brings home spoils,
  goes back to its day, cannot clear it twice); no raids from cleared camps; clearing a
  wolf den so no more packs come; a party beaten by a lair too strong for it; calling a
  party back; refusing places that are not lairs or not yet found; saving mid-assault; the
  version 11 migration; the lair status and notices; party task texts. Checked in the
  browser: the attack controls on a found camp, and the camp gone and marked cleared
  after a party cleared it.
- **Deviations**: lairs do not regroup or come back once cleared, and a beaten attack
  leaves the lair at full strength for the next. There are no rival factions, and guards
  do not patrol; the roadmap's "factions" and "patrols" are left for a later phase.
  Balance is covered by mechanic tests (stronger parties win sooner, too weak ones lose)
  rather than a separate balance suite.

### Phase 8 exit criteria

Bandit bands raid a settlement worth robbing and are fought off, or loot it, purely by the
mechanics: who is fit to fight, their arms and skill, walls that must be broken and towers
that shoot. Guards train and lead the defence, and parties can carry the fight to the
wolf dens and bandit camps and end those threats for good. Each part has simulation
tests, and each was checked in the browser.

## Delivered early: local saving and skipping the night

Requested by the player ahead of Phase 9; built between 6b and 6c.

- **Saving** (`packages/simulation/src/save.ts`): `Simulation.save()` captures the full state
  and RNG streams; `Simulation.load()` regenerates the world from the seed, checks its hash
  and restores the game exactly (tested: a loaded game stays hash-identical to one that
  never stopped). Save format version 1 with a migration chain ready for later phases;
  damaged, newer or incompatible saves are refused with a reason.
- **In the browser**: each game saves to its own slot in local storage — from the in-game
  menu, when exiting, and automatically every two in-game hours, every midnight and when the
  tab is hidden (so a reload loses little). The main menu's **Continue** resumes the latest
  save and **Load game** lists, loads and deletes saves, showing each save's survivors, food
  and buildings. Games hosted on
  the game server cannot be saved yet.
- **Skip night**: after sunset a "Skip night" button (or N) fast-forwards to sunrise in about
  two seconds. It is a simulation command, so the night is simulated in full (meals,
  heating, frost, births) — only faster — and works the same on the game server. Pausing
  stops it.
- **Auto-skip** (added after 6c, save version 4, protocol 11): an "Every night" box beside
  the clock skips every night from then on, until it is unticked. Pausing still stops the
  current night's skip.
- **Protocol 8, data version 8**: `skipNight` command, `clock.skipping`,
  `timing.nightSkipTicksPerSecond`.
- **Tests**: save round-trip and continued play, refused saves, worker save/load messages,
  save slots and full storage, night skip timing and determinism; e2e saves, continues and
  deletes a game.
- **Pending (Phase 9)**: cloud saves and accounts, saves for server-hosted games.

## Delivered early: moving exhausted gatherers, placement overlay

Requested by the player; built between 6b and 6c.

- **Auto-move**: gathering buildings (woodcutter, quarry, forager, …) whose reach is
  emptied move themselves at midnight to the best valid site within 30 tiles of the camp
  (most resources for the walk): a new one is ordered and paid for, keeping its wanted
  workers, and the old one is demolished for half its cost back. On by default, with a
  per-building toggle and a "Move now" button; when it cannot move (no site, not enough
  stock) the player is told once and it retries each night.
- **Suitability overlay**: while placing, every tile around the view where the building
  would fit is tinted green, brighter where more resources are in reach (or the soil is
  richer, for fields). It uses the simulation's own placement check, so it never disagrees.
- **Save format 2** (migration from 1 tested), protocol 9, data version 9
  (`construction.relocationRadius`); commands `setAutoRelocate`, `relocateBuilding`;
  events `buildingRelocated`, `relocationBlocked`.
- **Tests**: automatic move and its cost, keeping settings, switched off, blocked by stock
  and announced once, manual move, migration; overlay tiles match the placement check and
  are graded; e2e checks the legend and the toggle.

---

## Delivered early: presentation pass and threat awareness

Requested by the player after Phase 8, before Phase 9.

- **Look**: the terrain lights smoothly (normals shared at tile corners) and its colours blend
  across tiles with broad patches of variation, instead of flat-coloured squares. Filmic (ACES)
  tone mapping, a light distance haze and softer, sky-lit shadows replace the flat lighting.
  Trees have fuller, smooth-shaded crowns and every model can darken towards its base (a
  cheap ambient-occlusion stand-in). Each building now has its own materials and roof
  colour (moss-roofed log cabins, slate-roofed quarries, a red barn storehouse, a whitewashed
  healer's house…), with timber framing and windows.
- **Labels over the world** (`WorldOverlay`, HTML following the camera): an icon above every
  building; hovering a building or its icon shows its name and staffing ("Woodcutter's hut ·
  2/2 workers"); clicking opens its panel floating above the building (beside it when there is
  no room) and marks its workers, builders and patients with a beam, a ring and their names.
  Walls and gates only label themselves when pointed at.
- **Threats**: raiders and hunting wolves stand on pulsing red rings with a red marker naming
  them ("⚔ 3 bandits attacking", "🐺 4 wolves hunting"); while out of view the marker sits on
  the screen's edge with an arrow towards them, and clicking it looks there. Alerts say where a
  threat comes from ("5 bandits attacking from the north-east!") and offer **Show me**.
- **HUD**: the build menu has a tab per category (with how many of each are built); resources
  and buildings have icons; panels are restyled.
- **Saves**: games also save every two in-game hours and whenever the tab is hidden, so
  reloading loses little; the load screen lists each save's survivors, food and buildings.
- **Deviations**: icons are emoji (system font), not bespoke art (Phase 12); no screen-space
  ambient occlusion or textures yet.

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
