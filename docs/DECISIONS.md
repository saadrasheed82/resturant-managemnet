# Decisions

## D-1: Iterative delivery (2026-12-10)
Choice: Build a small working slice first (QR → order → confirm → station → served → paid), then add features in short increments.
Why: Default process; the full flow can be tried in the restaurant early and problems show up sooner.
Rejected options: Waterfall (build everything, then test). The user did not ask for it.

## D-2: Scope from user spec (2026-12-10)
Choice: Dine-in only. No delivery, no online payments. Customers order without logging in, through a QR table token.
Why: Stated by the user.
Rejected options: —

## D-3: Purpose is a sales demo (2026-12-10)
Choice: Add demo data, one-click role login, demo reset and branding settings (FR-70..73, FR-57).
Why: The user will show the app to restaurant owners to win paid work. It must be quick to show and easy to rebrand for each owner.
Rejected options: A throwaway mockup. The real rules (server pricing, audit, idempotency) are what make the app convincing to owners and reusable later.

## D-4: No tax or service charge; sizes with own price (2026-12-10)
Choice: Bill total = items − discounts. Each item has one or more sizes, and each size has its own price. Paid extras are not in v1.
Why: User's answers.

## D-5: Every new phone's first order needs confirmation (2026-12-10)
Choice: Devices start untrusted; staff confirming a device's first order makes it trusted.
Why: Stops someone using a photographed QR code from adding items to a table's bill. Confirmed by the user.

## D-6: Stack (2026-12-10, approved with design)
Choice: TypeScript; Fastify + Zod; SQLite via Drizzle; Socket.IO; React + Vite + Tailwind; bcryptjs; Vitest + Playwright.
Why: Free and well supported, with one language across the app. SQLite needs no database server, and this PC has none; Drizzle can switch to PostgreSQL for a real restaurant. Socket.IO reconnects on its own on weak networks.
Rejected options: Next.js on serverless hosting (weak support for live sockets); PostgreSQL now (extra setup with no benefit for a demo); Prisma (heavier, with engine binaries).

## D-7: Live updates by "changed" events + refetch (2026-12-10)
Choice: The server sends only "something changed" events, and screens re-fetch over HTTP.
Why: The database stays the single source of truth, and a screen that missed events catches up when it reconnects.
Rejected options: Sending full data in events (screens drift out of sync after a dropped connection).

## D-8: Demo login by account, not by role (2026-12-10)
Choice: `/api/auth/demo-login` takes a username, and the login page shows one button per demo account.
Why: There are four station accounts (Grill, Karahi, Pizza, Drinks); a button per role could not pick which station screen to open during a demo.
Rejected options: `{role}` as first designed.

## D-9: Browser tests use the installed Google Chrome (2026-12-10)
Choice: Playwright runs with `channel: 'chrome'` against its own database (`data/e2e.db`, ports 3100/5174).
Why: No extra browser download is needed on this PC, and tests never touch the demo database.
Rejected options: Playwright's bundled Chromium (about 150 MB extra download; can be added later for CI).

## D-10: Bills are recomputed from current lines; stored discount amounts are a record (2026-12-11)
Choice: `computeBill` works out every discount again from its kind and value each time a bill is shown. `discounts.amount` keeps what the discount took off when it was applied, for the audit trail. Percent discounts are a percentage of the full line total (or the bill after line discounts), capped at what is left. When there are several, the oldest is applied first.
Why: Cancelling a line removes its discount automatically, and "10% off the bill" still means 10% if the table orders more later. The total can never go negative or out of step with the lines.
Rejected options: Summing stored amounts (goes stale after a cancellation or a new order).

## D-11: Customer rate limits count per phone, not per IP (2026-12-12)
Choice: Ordering, calls, cancel and feedback limits are keyed by (a hash of) the phone's device key. Joining a table, which has no key yet, is limited per IP at 200/minute.
Why: The load test showed that all phones in a restaurant share the Wi-Fi's single public IP, so a per-IP limit of 20 orders a minute would have capped the whole restaurant.
Rejected options: Per-IP limits (block busy restaurants); no limits (spam).

## D-12: Customers do not see which staff member gave a discount (2026-12-12)
Choice: The customer bill shows the same lines, discounts, reasons and totals as the cashier's, with the staff name left out.
Why: Staff names are internal; the audit log keeps them.

## D-13: `upgrade-insecure-requests` only in production (2026-12-12)
Choice: The Content-Security-Policy asks browsers to upgrade to HTTPS only when NODE_ENV=production.
Why: On a plain-http demo over the restaurant Wi-Fi (e.g. http://192.168.1.20:3000), the header made phones try HTTPS for the app's own files, so the page would not load.


## D-14: PostgreSQL on Supabase instead of SQLite (2026-12-12)
Choice: The database is PostgreSQL, hosted on the user's Supabase project "resturant" (region ap-south-1, Mumbai, the closest to Pakistan). The server connects directly with `postgres` (postgres.js) using `DATABASE_URL`, the Supabase "Session pooler" URI. Without `DATABASE_URL`, or with a folder path / `memory://`, it runs PGlite (Postgres compiled to WebAssembly, in-process): unit tests (each test clones a ready, seeded template), e2e (`data/e2e-pg`) and offline dev (`data/pglite`). Schema changes stay Drizzle migrations in `drizzle/`; the server applies new ones at start. `0000_init` was applied to Supabase through the Supabase MCP, with a matching row in `drizzle.__drizzle_migrations` so the server does not re-run it. Row Level Security is on for every table with no policies, so Supabase's public REST API (anon/authenticated keys) cannot read or write anything, including staff password hashes; only the server's direct connection can. Concurrency: SQLite ran one write at a time, Postgres does not, so status changes lock their row (`FOR NO KEY UPDATE`), opening a visit locks the table row, a phone's orders lock its device row (idempotency), and bill numbers and cash closing use transaction advisory locks. Backups are JSON exports of every table (written by Postgres with `json_agg`, restored with `json_populate_recordset`); `npm run db:restore -- <file>`.
Why: User request: the app should use their Supabase database. A hosted database is also what an online demo (phase 8) needs. Both drivers are pure JavaScript, so npm's blocked install scripts are not a problem.
Rejected options: Supabase JS client / REST API from the server (would need permissive RLS policies or the service-role key, and loses SQL transactions); a local Supabase stack in Docker for tests (heavy; PGlite starts in-process); keeping SQLite for tests (different SQL dialect from production).

## D-15: Hosted on Vercel only (2026-12-12)
Choice: The app is published on Vercel and nowhere else (user's firm requirement). The build (`npm run vercel-build`, set in vercel.json) writes Vercel's Build Output API folder `.vercel/output/`: the web app as static files on Vercel's CDN, the whole Fastify API bundled by esbuild into one Node.js function (`server/vercel.ts`, region bom1 = Mumbai, next to the Supabase database), routing (`/api/*` → function, other paths → the single-page app), the same helmet security headers on pages as on the API, and a daily cron. Migrations run during the build (`db:migrate`), not on cold starts. On Vercel, DATABASE_URL uses Supabase's transaction pooler (port 6543), which shares a few real connections between all function instances.
- Live updates: Vercel Functions cannot hold WebSockets, so Socket.IO is replaced by Supabase Realtime broadcast. The server POSTs `changed {scope}` to Realtime's REST endpoint; browsers subscribe with `@supabase/realtime-js`. Channel names are HMACs of SESSION_SECRET, handed out by `GET /api/live` only to a valid staff session (staff + all channels) or device key (its table + all channels). Messages carry no data. If Realtime is not configured or drops, screens poll every 3 s (30 s safety re-fetch while it works). Measured in Chrome: 0.7 s from order to waiter screen.
- Backups: no lasting disk and no long-running timer on Vercel, so Vercel Cron calls `/api/cron/backup` daily (Bearer CRON_SECRET) and the snapshot is stored in a `backups` table (last 14, untouched by demo reset and restore); `npm run db:restore -- latest`. This protects against mistakes and bad resets, not against losing the Supabase project; `npm run db:backup` still downloads a file copy.
- Rate limits are counted per function instance, so they are looser than on one server; acceptable for a demo.
Why: Vercel is the only allowed host. Supabase is already in use, so its Realtime needs no new service.
Rejected options: Polling only (more function calls, slower updates); Vercel-hosted WebSockets (not supported); a separate WebSocket host (not allowed); Supabase Storage for backups (needs the service-role secret on Vercel).

## D-16: One Counter role instead of Waiter and Cashier (2026-12-14)
Choice: Staff roles are Counter, Station and Admin. Customer orders arrive at the counter; the counter confirms them (first order from each phone, A-5) and the items go to their stations (grill, pizza, ...); ready items are served from the counter; the counter takes payment, cancels/discounts with a reason and does the cash closing. One screen, `/counter`, with tabs: Confirm, Ready to serve, Table calls, Tables & bills, New order, Cash closing, Sold out. API paths `/api/waiter/*` became `/api/counter/*`. Migration `0002_counter_role` turns existing Waiter and Cashier accounts into Counter; restoring an older backup does the same. Old `/waiter` and `/cashier` links redirect to `/counter`. The demo account is `counter` (password unchanged). The customer's "Call waiter" button is now "Call staff"; the call type stays `WAITER` inside the database.
Why: User request: the restaurant runs a counter that does both jobs.
Rejected options: Keeping both roles and only adding a combined one (more roles to explain in a demo, and the split no longer matches how the restaurant works).
