# CONTEXT.md

Project terminology, architectural decisions, and domain language for "Lord of the Rinse."

## Glossary

### Command palette

Global Cmd+K / Ctrl+K overlay (Suite Gap #8). Powered by `cmdk`. Renders searchable commands from `useCommandStore`.

### Command registration

Modules call `register({ id, label, action, surface? })` on the Zustand store. Each command carries a `surface` field (`'storefront' | 'admin'`) so the palette can render grouped commands and filter empty groups. Modules `unregister` on cleanup.

### Surface

A deployment context for commands. `storefront` covers the customer-facing app; `admin` covers the admin dashboard at `/admin`. v1 ships the registration API and palette UI; product commands for each surface land independently.

## Decisions

### 2026-11-30 — Every external payload is bounded at the schema layer

- **Context:** The public checkout request accepted an unbounded `items` array and unbounded customer field lengths, and the variant schemas accepted unbounded attribute arrays and values. One request could drive a huge `IN()` lookup and a like-sized advisory-lock loop inside the checkout transaction, or stuff hundreds of rows into `variant_attributes`.
- **Decision:** The Zod schemas in `@lotr/shared` cap what the API will even parse: checkout carts at 100 lines and customer fields at realistic lengths, variant attribute refs at 10 entries (one per attribute type plus headroom) and 100 chars per value, settings values at 10 KB, stock reasons at 500 chars. The catalogue only has a handful of attribute types, so none of the caps is reachable by a legitimate request.
- **Consequence:** Oversized requests now fail with a 400 before any transaction opens. The caps are policy knobs like the discount tiers: if the shop ever sells 100-line carts, the constant moves in one place.

### 2026-05-21 — Admin lives in `packages/app` at `/admin`

- **Context:** Issue #59 (Better Auth) grooming found `packages/api` did not exist despite #57 being closed. Option A confirmed: backend-first auth requiring `packages/api` workspace.
- **Decision:** Admin dashboard lives at `/admin` within `packages/app/src/routes/admin.tsx` (not a separate workspace). Auth middleware and session handling live in `packages/api`.
- **Consequence:** #59 blocked until #57 and #58 are implemented. #74–#82 track child work. All admin routes protected; first-user-only signup enforced.

### 2026-05-21 — Command palette proceeds in parallel with admin PRD

- **Context:** Issue #44 was paused pending PRD #56 (admin dashboard). Grooming HITL confirmed cmdk infrastructure does not depend on admin routes.
- **Decision:** Palette infra proceeds in parallel. `useCommandStore` supports dual-surface registration from day one. Admin product commands land when admin routes exist.
- **Consequence:** #44–#47 are unblocked. #56 body updated to reflect this.

### 2026-11-30 — The server owns the discount policy

- **Context:** The storefront kept its own copy of the bulk discount tiers while checkout resolved the tiers from Postgres `commerce_settings.discount_tiers`. The shop quoted $39.15 and charged $43.50 for the same cart.
- **Decision:** One resolver, `packages/api/src/lib/discount-tiers.ts`, owns the policy. `/api/catalog` publishes the resolved tiers, the storefront quotes from them and holds no default copy, and checkout resolves the same list. A missing row falls back to the platform defaults; a malformed value falls back too and logs a warning.
- **Consequence:** The quoted total and the charged total are the same numbers. The app cannot fall back to its own tiers, so a catalog that fails to load means no discount, which under-quotes rather than over-charges.

### 2026-11-30 — Checkout refuses a total the customer did not confirm

- **Context:** The catalog query lives in the client cache, so an operator edit between the customer's page load and the checkout could charge a different amount than the one on screen.
- **Decision:** The checkout request carries `quotedTotal`. The server compares it with the total it computed inside the order transaction and answers `409` with its own total before writing anything. The storefront refetches the catalog and asks the customer to confirm the new total.
- **Consequence:** A price or tier change can no longer be charged silently. The customer confirms the new number, and no order exists when the price moved. The confirmation page, the cart and the order summary show what the server charged.

### 2026-11-30 — The admin panel edits the policy the shop charges

- **Context:** The admin Discounts page wrote the SQLite `admin_discounts` table, which nothing in the storefront reads. There was no view of the orders the shop had taken.
- **Decision:** The Discounts page reads the effective tiers from `/api/catalog` and writes them through `PUT /api/admin/settings`, with `DELETE /api/admin/settings/discount_tiers` restoring the platform defaults. Orders are read from `/api/orders`, and the server sends the allowed status transitions with the order so the panel does not keep its own copy.
- **Consequence:** An operator edit now changes what customers are quoted and charged. The legacy SQLite routes stay, so the Products and Options pages still edit tables the storefront does not read. That gap is known and untouched.

### 2026-11-30 — The storefront only sells what the catalog stocks

- **Context:** The variant matcher skipped any dimension whose selected value was not sold. A selection with nothing left to narrow on matched an arbitrary variant, so the cart could hold a different soap at a different price.
- **Decision:** A selection that cannot narrow the catalogue matches nothing, and the form says so. Dimensions that no sellable variant carries, a cosmetic colour for instance, still do not narrow the search.
- **Consequence:** "This combination isn't in the catalogue yet" now means it. The panels read one catalogue and one policy each, and neither has a second copy to drift.

### 2026-11-30 — Every rate limiter owns its buckets

- **Context:** All `rateLimit()` calls shared one module-level bucket map keyed `ip:<addr>`. The `/api/*` limiter and each route limiter (checkout 10/min, admin login 5/min) therefore incremented the same bucket, so every request counted twice against a route's budget: checkout really allowed 5/min and login 2.5/min.
- **Decision:** Each `rateLimit()` call now namespaces its bucket keys (`lim<seq>:...`). Limits mean what their options say, verified against a live server (a 10/min route blocks exactly at the eleventh request).
- **Consequence:** A route limiter and the global limiter each keep their own count for the same client. `resetRateLimit()` still clears everything.

### 2026-11-30 — Admin list endpoints hand back a bounded tail

- **Context:** `GET /api/orders` and `GET /api/admin/stock-movements` selected every row ever written before responding; the admin dashboard degraded linearly with order history.
- **Decision:** Both lists cap at the 500 most recent rows. `production-queue` stays uncapped on purpose: truncating it would silently hide soaps the shop still owes.
- **Consequence:** Older orders and movement history are reachable by filtering to what you need rather than scrolling one unbounded payload.

### 2026-11-30 — Request bodies are capped at 1 MiB

- **Context:** Every route validates with Zod after the body is parsed, so an unbounded request was fully parsed into memory before being rejected — a cheap denial-of-service vector on every public endpoint.
- **Decision:** The hono `bodyLimit` middleware rejects `/api/*` bodies over 1 MiB with 413 before parsing. A 100-item checkout payload is a few kilobytes, so the cap is far above legitimate traffic.
- **Consequence:** Wholesale-scale carts (100 items × ~200 bytes) still fit comfortably; anything larger needs a dedicated bulk-order channel.
