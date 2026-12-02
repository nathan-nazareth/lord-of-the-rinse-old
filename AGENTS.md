# Repository Guidelines

## Project Overview

Lord of the Rinse — a handcrafted organic soap storefront with an operator
admin panel. Customers configure a soap (shape, scent, colour, size, quantity),
add it to the cart and place the order; the API allocates stock, records the
order and queues the production.

The repository is a **Bun workspace monorepo**:

| Package | Name | What it holds |
|---|---|---|
| `packages/app` | `@lotr/app` | React 19 SPA: storefront + admin panel. Vite 6, TanStack Router (file routes), TanStack Query, Tailwind CSS 4, Zustand. |
| `packages/api` | `@lotr/api` | Hono HTTP API. `bun run dev:api` serves it through `@hono/node-server`; production runs the same app on Vercel via `src/vercel-entry.ts` (bundled to `api/_handler.js`). Drizzle ORM, Zod validation from `@lotr/shared`. |
| `packages/db` | `@lotr/db` | Drizzle schemas and clients: Postgres for the catalogue/orders/stock, libsql (SQLite) for the legacy admin tables. |
| `packages/shared` | `@lotr/shared` | Zod schemas and constants used by both the API and the app. |

Two databases, on purpose:

- **Postgres** (`DATABASE_URL`): variants, catalogue attributes, orders,
  order lines, stock movements, notification attempts, better-auth tables.
- **libsql/SQLite** (`ADMIN_SQLITE_URL`): the admin tables
  (`admin_options`, `admin_discounts`, `admin_products`). These routes use
  `adminDb` from `@lotr/db/admin`, not the Postgres `db`.

## Repository Layout

```text
├── packages/
│   ├── app/
│   │   ├── src/components/   # UI (SoapForm, Cart, CheckoutPage, admin/LoginForm, …)
│   │   ├── src/hooks/        # Data fetching (useAdminCatalog, useCatalog, …)
│   │   ├── src/stores/       # Zustand stores (cart, command bar, admin session, rate limit)
│   │   ├── src/routes/       # TanStack file routes; routeTree.gen.ts is generated
│   │   ├── src/utils/       # Pure helpers (pricing, validators, error logging)
│   │   └── tests/            # Playwright e2e specs
│   ├── api/
│   │   ├── src/routes/       # Hono routers (checkout, catalog, orders, admin/*)
│   │   ├── src/middleware/   # adminAuth (HMAC bearer), rateLimit
│   │   ├── src/lib/          # auth-token, better-auth setup
│   │   └── src/test-utils/   # Integration helpers (real Postgres client, db mocks)
│   ├── db/
│   │   ├── src/schema/       # Drizzle schemas (Postgres + admin-sqlite)
│   │   └── drizzle/          # Generated Postgres migrations
│   └── shared/src/schemas/   # Zod schemas
├── docs/                     # Long-form documentation
├── specs/                    # Feature specs and plans
└── CONTEXT.md                # Glossary and decision log
```

## Build, Test, and Development Commands

| Command | Description |
|---|---|
| `bun install` | Install dependencies (workspace root). |
| `bun run dev` | Vite dev server for the app on <http://localhost:3000>. |
| `bun run dev:api` | API on <http://localhost:3001>. |
| `bun run build` | Production build of the app. |
| `bun run lint` | Biome check (lint + format + import order) across all four packages. |
| `bun run format` | Biome format the app package. |
| `bun run typecheck` | `tsc --noEmit` across app, api, db and shared. |
| `bun run test` | Unit tests of every package (app, api, db, shared). |
| `bun run test:e2e` | Playwright storefront specs. |
| `bun run --filter @lotr/api test` | One package's tests only. |

The app dev server proxies `/api/*` to the API on port 3001, so run both.

## Coding Style and Naming Conventions

- **Language:** TypeScript, strict mode, ES2022, bundler module resolution.
- **Linting/formatting:** Biome (see `packages/*/biome.json`). Two-space indent,
  single quotes, semicolons, trailing commas, line width 100, **LF line endings**.
- **Only Bun.** No npm/pnpm/yarn lockfiles; `bun.lock` is the single lockfile.
- **Path aliases:** `@/*` → `packages/app/src/*` in the app; `@lotr/db`,
  `@lotr/db/schema`, `@lotr/db/admin`, `@lotr/shared`, `@lotr/shared/schemas`
  across the workspace packages.
- **Components:** PascalCase `.tsx`; hooks `use` prefix; services/utilities
  camelCase `.ts`; shared types are named exports in `src/types/`.
- **Commits:** Conventional Commits (`feat:`, `fix:`, `test:`, `chore:`, `docs:`).
  One logical change per commit; side fixes in their own commit.

## Testing Guidelines

Three tiers, all run with Vitest except the last:

1. **Unit** — co-located `*.test.ts` / `*.test.tsx` next to the source. The app
   runs in `happy-dom`; the API mocks `@lotr/db`.
2. **Integration** — `*.integration.test.ts` against a real Postgres. Set
   `TEST_DATABASE_URL` (defaults to `postgresql://postgres:postgres@localhost:5432/lotr_test`).
   The suites share one database, so `packages/api/vitest.config.ts` sets
   `fileParallelism: false`; they skip themselves when the database is
   unreachable. `packages/db` has one too: it replays the drizzle migration
   chain on a throwaway database it creates and drops.
3. **E2E** — Playwright in `packages/app/tests/`. The Vite dev server needs over
   a minute to boot on a cold cache, so the config allows 180 s for the server
   and 120 s per test, and runs a single worker. Point `CHROME_PATH` at a local
   Chrome binary to skip `playwright install`.

CI (`.github/workflows/ci.yml`) lints, typechecks, tests (with a `lotr_test`
Postgres service) and builds every package on push.

## Things That Will Bite You

- **The route tree is generated.** `TanStackRouterVite` has to be registered
  *before* `react()` in `packages/app/vite.config.ts`, otherwise
  `autoCodeSplitting` silently does nothing and every route lands in one chunk.
- **The admin API is bearer-authenticated with an HMAC token.**
  `ADMIN_TOKEN_SECRET` signs it, `ADMIN_PASSWORD` (≥ 16 characters) is the login
  password. `/api/admin/*` and `/api/orders/*` require the token; the login
  route is mounted before that guard so it stays reachable.
- **Checkout is concurrency-safe.** It takes a Postgres advisory lock per order
  reference and per variant, allocates from stock and produces the remainder.
  Never "simplify" those locks away. Under heavy machine load the concurrency
  suites can still trip a transient Postgres deadlock between parallel
  checkout transactions; re-run the file on its own before investigating.
- **better-auth is mounted at `/api/auth/*` but public sign-up is disabled.**
  There is no customer account UI in the app yet.
- **The admin SQLite tables have their own schema.** They are created with
  `bun run --filter @lotr/db admin:push`, seeded with `admin:seed`, and are not
  touched by the Postgres migrations.
- **The admin panel has two catalogues.** The Products and Options pages still
  edit the SQLite `admin_products` and `admin_options` tables, which the
  storefront never reads. The storefront sells the Postgres `soap_variants`.
  The Discounts page and the Orders views read what the storefront reads.
- **Checkout refuses a stale quote.** The client sends `quotedTotal` and the
  server answers `409` when its own total differs. Keep that check, it is the
  only thing that stops a price edit from being charged silently.

## Environment Variables

| Variable | Used by | Purpose |
|---|---|---|
| `DATABASE_URL` | api, db | Postgres connection string. |
| `TEST_DATABASE_URL` | api tests | Postgres database used by the integration suites. |
| `ADMIN_SQLITE_URL` | api, db | libsql file for the admin tables. |
| `ADMIN_TOKEN_SECRET` | api | HMAC key for the admin bearer token. |
| `ADMIN_PASSWORD` | api | Admin login password (≥ 16 characters). |
| `CORS_ORIGIN` | api | Allowed origin(s); comma separated, `*` allowed. |
| `BETTER_AUTH_SECRET` | api | better-auth signing key (required in production). |
| `WEB3FORMS_ACCESS_KEY` | api | Key for the order notification webhook. |
| `VITE_API_URL` | app | API base URL; empty in dev because Vite proxies `/api`. |
| `VITE_ADMIN_BACKEND_URL` | app | Admin API base URL used by the admin panel. |
| `PORT` | api | API port, default 3001. |
