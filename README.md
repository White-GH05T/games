# Frontier

A browser-based 3D isometric survival strategy game. Lead a handful of survivors from a
wilderness camp to a thriving civilization — single-player in the browser, with
cooperative and competitive multiplayer on an authoritative server.

> **Status:** Phases 1–5 (foundation, 3D environment, core economy, construction, survivors) complete. See [`docs/ROADMAP.md`](docs/ROADMAP.md) for
> what is playable now and what comes next, and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
> for how it is built.

## More games

The home page's **My games** panel lists every game in this collection. Besides Frontier:

- **Carrom** — against the computer, a friend on the same device, or a friend online. Drag
  the striker along your baseline (or use the slider / ← →), pull back anywhere on the board
  to aim, release to shoot.
  **Madness** mode seats 2 to 8 people and computers, on one device or online, and the board has
  a side for each of them: a rectangle for two, a triangle for three, up to an octagon. Everyone picks
  a coin colour and clears it first to win. Marked coins carry tasks that pay out powers such as
  extra lives, stones on the board, covered corners, ghost coins and mirrored aim.
- **Hole It** — steer a black hole through 3D worlds, swallowing anything smaller than you
  to grow. Every stage is a new world (city, forest, sea, desert, fruit picnic, farm, snowland,
  candy land and space, then round again with new missions), each with its own clock, devour goal and mission such
  as "eat 40 fish". Big things add time; clearing 100% jumps straight to the next stage.
  Mouse, touch drag or WASD / arrow keys; Esc pauses.
- **Sticky Fight** — an endless survival brawler: one stick fighter against an ever-growing
  horde. Weapons attack on their own; level up with energy, open treasure chests for
  ancient, modern, magic and supernatural weapons, and spend gold in the Forge on
  permanent upgrades. WASD / arrow keys or touch drag to move, Space to dash. Two can
  play on one device: WASD + Space and arrow keys + Enter, or half of a touch screen each.
  Each has their own skills, and a fallen partner can be helped back up.
- **Nova Strike** — a 3D space shooter with endless levels. Each level is a run of enemy
  waves and a mothership boss in a new sector of space. Power-ups stack without limit, and
  coins buy five starfighters (each with its own ability), five weapons with unlimited
  levels, and endless armour, shield, engine, damage and other upgrades. Mouse, WASD / arrow
  keys or touch drag to fly; guns fire on their own; Space uses the ship's ability.

- **Chess 3D** — against the computer at four levels, a friend on the same device, or a
  friend online. Tap a piece, then a glowing square. **Madness** can be played in the same three
  ways: each player splits 250 secret coins between their pieces. Pieces
  that move more than they are paid for get frustrated and can be bribed; players can also buy
  enemy pieces, donate coins, break squares, and once per game rage for two moves in one turn.
  Bribing a piece or breaking a square takes a piece of your own that could move there. The
  rules of both live in `packages/shared/src` (`chess.ts` and `madness-chess.ts`), so that every
  way to play uses the same ones; `MadnessChess.view` leaves out whatever a player may not know,
  and it is all the computer (`madness/computer.ts`) gets to see.
- **Thunder Pinball** — a 3D table with four levels, from a slow one with a long ball saver to
  Hell, which pays five times the points. Spell STORM and hit the eye for multiball. Play
  solo, take turns with a friend on one device, or race a friend online while watching their
  table live. Hold to pull the plunger and let go; then the left and right halves of the
  screen (or ← and →) work the flippers.
- **Jet Ace** — a 3D jet fighter game flown in steps: catapult off the carrier, reach the
  area, fight, then land back on deck. Ten missions (dogfights, bombers, a run through a fjord,
  warships, missile sites and a duel) and patrols that never end after them. Credits buy five
  jets, four missiles, paint and endless upgrades; Easy to Hell pay ×1 to ×4. Mouse, WASD / arrow
  keys or a thumb to steer; Space for the gun, F missiles, R flares, Shift boost, X brake, and L
  lets the autopilot land. The rules are in `jet/sim.ts`, the missions in `jet/content.ts`.

The home page lists the games; Frontier's own menu (new game, continue, load, settings)
opens from its card at `#/frontier-menu`.

The site is an installable app (PWA): a web manifest with icons, and a service worker built
by `apps/web/pwa.ts` that keeps every game on the device, so the installed app opens full
screen and plays offline. Each deploy gets a fresh cache.

All of them run in the browser (`apps/web/src/arcade`). Every game has its own address
(`#/carrom`, `#/hole-it`, `#/sticky-fight`, `#/nova-strike`, `#/chess-3d`,
`#/pinball`, `#/jet-ace`), so the browser's Back button returns to the games list.

### Playing online

Chess (Classic and Madness), Carrom and Thunder Pinball can be played between two devices, and
Carrom's Madness mode between up to eight. The home page asks once for a name and
an emoji picture (both can be changed later) and makes the player's own code, such as
`ARUN-7K4Q`. Whoever opens a game with **Online → Invite a friend** can be joined with that
code, typed on the home page or in the game, or with a link (`#/join/ARUN-7K4Q`). There are no
accounts: the profile stays on the device. Players can chat during and after a game; messages
are kept in the room only until one of them leaves (in Madness Carrom, until everyone else has).
In Madness Carrom the computer plays for whoever leaves, loses connection or takes longer than a
minute.

In most games the server only passes on what the players do, and each device checks it. In
Madness Chess the players have secrets, so the server plays the real game (`madness.ts` in
`apps/rooms/src`): it checks every action and tells each player only what `MadnessChess.view`
lets them know.

The room server is `apps/rooms`, a Cloudflare Worker with one Durable Object per code. Run it
locally on :8787 beside the web app:

```bash
pnpm --filter @frontier/rooms dev
```

To deploy it, sign in with `pnpm --filter @frontier/rooms exec wrangler login` (or set
`CLOUDFLARE_API_TOKEN`), then:

```bash
pnpm build:packages && pnpm --filter @frontier/rooms run deploy
```

The live site uses `aruran-games-rooms.aruran-games.workers.dev`, set in
`apps/web/src/config.ts` (`roomsUrl`); `VITE_ROOMS_URL` overrides it when building. With `null`
there, the online options are hidden. The sites
allowed to use the server are listed in `ALLOWED_ORIGINS` in `apps/rooms/wrangler.jsonc`.

## Stack

| Area        | Technology                                                        |
| ----------- | ----------------------------------------------------------------- |
| Client      | React 19, TypeScript, Vite 8, Babylon.js 9, Tailwind 4, Zustand 5 |
| Simulation  | Pure, deterministic TypeScript (`packages/simulation`)            |
| API         | NestJS 12, Prisma 7, PostgreSQL 16                                |
| Multiplayer | Colyseus 0.18 (WebSocket, server-authoritative)                   |
| Tests       | Vitest, Playwright                                                |

## Repository layout

```
apps/web           Game client (menus, HUD, 3D renderer)
apps/api           REST API (health today; auth, profiles, saves later)
apps/game-server   Colyseus server running the simulation authoritatively
apps/rooms         Room server for online arcade games (Cloudflare Worker)
packages/shared    Command protocol, ids, Result type
packages/game-data Data definitions (resources, difficulties, seasons, timing) + schemas
packages/simulation Deterministic simulation, RNG, noise, hosts
packages/db        Prisma schema, migrations and client
e2e                Playwright end-to-end tests
docs               Architecture and roadmap
```

## Getting started

Requirements: Node.js 22.18+ (see `.nvmrc`), pnpm 10, and PostgreSQL 16 (Docker is the
easiest way to get it).

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
docker compose up -d
```

```bash
pnpm db:migrate
```

```bash
pnpm dev
```

Then open http://localhost:5173. `pnpm dev` builds the Node packages, then runs the
TypeScript watcher, the API (:3001), the game server (:2567) and the web app (:5173).

Single-player runs entirely in the browser, so the web app alone is enough to play:

```bash
pnpm --filter @frontier/web dev
```

### Controls

| Action             | Input                                      |
| ------------------ | ------------------------------------------ |
| Pan                | WASD / arrow keys, right-drag, edge scroll |
| Zoom               | Mouse wheel                                |
| Rotate 90°         | Q / E                                      |
| Pause / resume     | Space                                      |
| Speed 1× / 2× / 4× | 1 / 2 / 3                                  |
| Skip the night     | N, or "Skip night" beside the clock        |
| Skip every night   | Tick "Every night" beside the clock        |
| Inspect            | Click a survivor, tile or building         |
| Send a scout       | Select a survivor, "Send scouting…", click |
| Search a ruin      | The same, then click a ruin you have found |
| Ledger             | L                                          |
| Population list    | P                                          |
| Expeditions        | X, or "Expeditions" in the resource bar    |
| Build menu         | B                                          |
| Claim more land    | Build an Outpost near the golden border    |
| Rotate building    | R (while placing)                          |
| Place building     | Click; Shift+click to place several        |
| Cancel placement   | Esc or right-click (also cancels scouting) |
| Menu (save, exit)  | Esc                                        |

Single-player games save to this browser: from the menu, on exit and automatically every
midnight. **Continue** on the main menu resumes the latest save; **Load game** lists them.

## Scripts

| Command           | What it does                                                        |
| ----------------- | ------------------------------------------------------------------- |
| `pnpm dev`        | Run every service in watch mode                                     |
| `pnpm build`      | Build all Node packages and the production web bundle               |
| `pnpm typecheck`  | Type-check every project                                            |
| `pnpm lint`       | ESLint (includes the simulation purity rules)                       |
| `pnpm format`     | Prettier                                                            |
| `pnpm test`       | Unit and integration tests (API tests need `TEST_DATABASE_URL`)     |
| `pnpm test:e2e`   | Playwright tests against the built app (run `pnpm build:e2e` first) |
| `pnpm db:migrate` | Create/apply a Prisma migration in development                      |

The Playwright tests start `vite preview` and the game server themselves. To use an
already installed Chromium instead of Playwright's download, set
`PLAYWRIGHT_CHROMIUM_PATH`.

## Configuration

Server-side settings live in the root `.env` (see `.env.example`); web client settings in
`apps/web/.env` (see `apps/web/.env.example`). Never commit real credentials.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md).
