# Lord of the Rinse

Organic soap builder. Customers configure a soap (shape, scent, colour, size, lavender
pieces), add it to a cart and check out. The order lands in Postgres and the shop is
notified through Web3Forms. A separate admin panel manages the catalog, stock and
pricing.

## Stack

| Layer    | Choice                                                                 |
| -------- | ---------------------------------------------------------------------- |
| Frontend | React 19, Vite 6, TanStack Router, TanStack Query, Zustand, Tailwind 4 |
| Backend  | Hono, Drizzle ORM, Postgres, better-auth                                |
| Shared   | Zod schemas used by both the API and the app                            |
| Tooling  | Bun workspaces, Biome, Vitest, Playwright                               |

## Repository layout

```text
packages/
  app/      React storefront and admin panel (Vite, port 3000)
  api/      Hono API (port 3001)
  db/       Drizzle schema, migrations, seed scripts
  shared/   Zod schemas and types shared by app and api
```

## Prerequisites

- [Bun](https://bun.sh) (the repo uses `bun.lock`; do not use npm or pnpm)
- Postgres 14+ reachable on `localhost:5432`

## Local setup

```bash
bun install

# Create the databases (the API and the integration tests each use one).
createdb lotr
createdb lotr_test

# Apply the schema.
bun run --filter @lotr/db migrate

# Create the admin panel tables, then seed the admin options.
bun run --filter @lotr/db admin:push
bun run --filter @lotr/db admin:seed

# Copy the environment template and split it into the per-package files Bun
# actually loads (see the header of .env.example for which keys go where).
cp .env.example packages/api/.env
cp .env.example packages/app/.env
```

`packages/api/.env` needs at least `DATABASE_URL`, `ADMIN_PASSWORD` (16+ characters),
`ADMIN_TOKEN_SECRET` and `BETTER_AUTH_SECRET`. Generate the secrets with
`openssl rand -base64 32`.

## Running

```bash
bun run dev      # app on http://localhost:3000, proxies /api to :3001
bun run dev:api  # API on http://localhost:3001
```

The Vite dev server proxies `/api/*` to the API, so the storefront needs no extra
configuration in development. In production `VITE_API_URL` stays empty and the
`/api/*` rewrite in `vercel.json` points at the deployed API.

### Operations notes

- `GET /health` answers from the process alone; `GET /health/deep` also runs
  `select 1` against Postgres and answers 503 when it cannot, for uptime
  monitors and deploy checks.
- Every `/api/*` request is rate limited to 120/min per client; checkout adds
  its own 10/min and admin login 5/min. Bodies over 1 MiB are rejected with
  413 before parsing.
- The admin order list and stock-movement history return the 500 most recent
  rows; production queue is uncapped because truncating it would hide open
  work.

## Commands

| Command                | What it does                                            |
| ---------------------- | ------------------------------------------------------- |
| `bun run dev`          | Start the storefront dev server                          |
| `bun run dev:api`      | Start the API server                                    |
| `bun run build`        | Build the app into `dist/` and bundle the API handler   |
| `bun run lint`         | Biome lint across app, api, db and shared               |
| `bun run typecheck`    | `tsc --noEmit` across app, api, db and shared           |
| `bun run format`       | Biome format the app with write                         |
| `bun run test`         | Vitest for every package                                |
| `bun run test:e2e`     | Playwright end-to-end tests                             |
| `bun run --filter @lotr/api test` | Vitest for the API (unit + integration)     |

### Tests

- **Unit** (`packages/app`, `packages/api`, `packages/shared`): Vitest, co-located
  `*.test.ts(x)` files.
- **Integration** (`packages/api/src/routes/*.integration.test.ts`): run against a real
  Postgres, which is the only way to exercise advisory locks, row locks and unique
  constraints. They need `TEST_DATABASE_URL` and skip when the database is
  unreachable. Create it once with `createdb lotr_test`; the suite applies the
  migrations itself.
- **End-to-end** (`packages/app/tests`): Playwright against the dev server.

The API test files share one database, so `packages/api/vitest.config.ts` disables
file parallelism.

### CI

`.github/workflows/ci.yml` lints, typechecks, tests and builds every package on
push and PR. It runs the API integration suites against a `postgres:16` service
container, so the advisory-lock and row-lock coverage really executes.

A second `e2e` job boots the Vite dev server and drives the Playwright specs
with the runner's preinstalled Chrome (no API or database needed — the specs
intercept their API traffic). Superseded runs on the same ref are cancelled.

### Deployment notes

`vercel.json` builds the SPA into `dist/` and serves the API from the root
`api/index.ts` shim, which re-exports the bundled `api/_handler.js` produced by
`bun run build`. The `/api/*` rewrite points there. `wrangler.jsonc` deploys the
storefront assets to Cloudflare.

The admin SQLite database is a local artifact (recreate it with
`bun run --filter @lotr/db admin:push` and `admin:seed`); it is gitignored.

## Admin panel

The panel lives at `/admin` inside the app. It authenticates against
`POST /api/admin/auth/login` with `ADMIN_PASSWORD` and receives a short-lived HMAC
token (`ADMIN_TOKEN_SECRET`). Public sign-up through better-auth is disabled; customer
accounts are provisioned out of band.

## Domain notes

- Order references are `LOR-YYYYMMDD-NNNN`, allocated under a Postgres advisory lock so
  concurrent checkouts never collide.
- Stock is a ledger (`stock_movements`), not a counter. A checkout allocates what is on
  hand and marks the remainder as `quantity_to_produce`; cancelling an order posts a
  `cancellation_restock` movement.
- Order status moves along `new → processing → fulfilled`, with `cancelled` reachable
  from the first two states.

`CONTEXT.md` holds the glossary and the recorded decisions.
