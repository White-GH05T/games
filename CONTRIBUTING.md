# Contributing

## Branches

Work happens on the current branch unless a new one is explicitly requested. New branches
use lowercase, hyphenated names with a type prefix:

- `feature/<description>` — new features
- `bugfix/<description>` — bug fixes
- `hotfix/<description>` — urgent fixes
- `refactor/<description>` — refactoring
- `update/<description>` — general updates

## Commits

- One logical change per commit, with a [Conventional Commits](https://www.conventionalcommits.org/)
  message (`feat(simulation): …`, `fix(web): …`, `docs: …`, `chore: …`).
- Never commit secrets, `.env` files or generated output (`dist/`, Prisma client).
- Never rewrite shared history or force-push without agreement.

## Before pushing

```bash
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Run `pnpm test:e2e` when touching the client, hosts or game server.

## Rules of the codebase

- **Gameplay lives in `packages/simulation`.** The client renders and sends commands; it
  never decides outcomes. Core packages must not use `Math.random`, `Date`, timers, DOM,
  Node or engine APIs (ESLint enforces this).
- **Balance lives in `packages/game-data`.** No magic numbers in systems; add a field to a
  schema and a value to the data instead.
- **Every player action is a command** validated by a zod schema and by game rules.
- **No fake features.** Unimplemented features are shown as disabled with the phase that
  delivers them, never as placeholder screens.
- **Migrations are append-only.** Create one with `pnpm db:migrate --name <change>`; never
  edit a merged migration.
- Update `docs/ARCHITECTURE.md` when a decision changes, with the reason.
