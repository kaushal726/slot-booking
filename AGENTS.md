# Rules for this repo

Slot booking SaaS. Two products (badminton, turf) and an admin site that runs them, one codebase, one D1 database.

## Structure
- `apps/<product>`: thin. Branding, colours, module list, Cloudflare config. Nothing else.
- `modules/<name>`: a feature. `server/`, `web/`, `shared/`.
- `packages/core`: sign-in, venues, team, plan, payments ledger, audit. `packages/ui`: design system. `packages/db`: migrations.
- Imports go apps -> modules -> packages. Modules never import each other. `npm run lint` enforces it.
- Never branch on a product or a venue in shared code. Add a `Brand` field, a setting or a module.

## Security
- Everything after `requireUser` in `packages/core/server/app.ts` is closed by default. Give every new route an `allow(...)` permission.
- The admin site has its own API (`createAdminApi`) and roles (`packages/core/shared/adminAccess.ts`). Every route there needs an `allowAdmin(...)` permission. Never add admin routes to a product.
- Modules reach the database only through `TenantDb`. The shop id is always `?1`.
- Public routes return free/not free, never who booked.
- Secrets go in Cloudflare secrets, never in `wrangler.toml` or code.

## Data
- Money is integer paise. Payments are append-only; corrections are reversal entries.
- Times are UTC milliseconds. A booking belongs to the business date it started on, even past midnight.
- `bk_units` is what prevents double booking. Write bookings only through `modules/booking/server/bookings.ts`.
- Never edit an applied migration. Add a new one, and only add to the schema.
- D1 has no interactive transactions. Use `batch()`, and make every dependent write conditional.

## Before saying it's done
`npm run check`, then look at the changed screens at 375, 768 and 1280px.

## UI
No emoji, gradients, heavy shadows, `100vh`, coloured left stripes, or text on the bare page background. Tap targets are at least 44px.
