# Progress

**Phase:** 8. Deployment on Vercel (site live at resturant-managemnet.vercel.app; API crash fixed, waiting for the fix to be pushed and redeployed). Customer screens restyle design still waiting for approval.
**Next step:** Push (the PGlite bundle fix and the Counter role, D-16) so Vercel redeploys; the build runs migration 0002, which turns the live waiter/cashier accounts into Counter; then check the live site (login as `counter`, order, confirm, pay, live update, cron). Then, if the user approves the customer visual design in docs/DESIGN.md ("Customer screens: visual design"), build it, keeping e2e selectors working, then QA screenshots on phone width.
**Blocked / waiting on user:** approval of the customer screens design; approval and hosting choice for deployment.

## Plan (milestones; each ends with something that runs)
Risks: (1) Native modules on Node 26 / Windows → choose pure-JS or prebuilt packages, verify at setup. (2) Phone browsers block autoplay sound → "Start" tap on station screen. (3) Weak restaurant Wi-Fi → idempotent orders + auto-reconnect + refetch. (4) Scope creep before the pitch → demo script (FR-73) drives priorities.

### M1 Setup
- [x] Git repo, folder layout, pinned dependencies, lint/format, Vitest, .env.example, README
- [x] DB schema + migrations + seed data (FR-70); `npm run db:reset` (FR-71 command part)
- [x] Staff login/logout, role guard, demo one-click login (FR-60, FR-72)

### M2 Core slice: scan → order → confirm → station → served → paid
- [x] Money helpers + pricing service with unit tests (NFR-1, 2)
- [x] Customer join + menu + cart + place order, idempotent (FR-1..5)
- [x] Waiter confirm/reject, device trust (FR-20, A-5)
- [x] Station screen: own items, Preparing → Ready (FR-30, 31)
- [x] Waiter ready list → Served (FR-21)
- [x] Cashier open tables, bill, mark Paid → session closes (FR-40, 42, 12)
- [x] Socket.IO live updates (FR-6, NFR-7)
- [x] End-to-end test of the whole slice

### M3 Customer extras
- [x] Order status view, order more, cancel before confirm (FR-6..8)
- [x] Call waiter / request bill + waiter calls tab (FR-9, 22)
- [x] Bill view, feedback + Google link (FR-10, 11)
- [x] Waiter places order for a table (FR-23)

### M4 Cashier
- [x] Cancel items + discounts with reason, audit (FR-41, 56)
- [x] Printable bill, unserved-item warning (FR-43, 45)
- [x] Daily cash closing (FR-44)

### M5 Admin
- [x] Menu, categories, sizes, sold-out, stations (FR-50..52, 59)
- [x] Tables + QR print sheet + regenerate (FR-53)
- [x] Staff management (FR-54)
- [x] Settings & branding (FR-57)
- [x] Daily sales report, audit log, feedback list (FR-55, 56, 58)

### M6 Demo polish and release
- [x] Station delay highlight + sound (FR-32, 33)
- [x] Visual polish pass, demo reset (FR-71), demo guide (FR-73)
- [x] Testing phase: TEST_PLAN filled, edge cases
- [x] Security & quality review
- [x] Vercel-ready build (D-15): static + one function in bom1, Supabase Realtime, cron backups
- [ ] Live on Vercel (needs env vars in the Vercel project)

### Database on Supabase (user request, 2026-12-12, D-14)
- [x] PostgreSQL schema + migration, RLS on all tables; applied to Supabase project "resturant" via MCP
- [x] Server code async on Postgres, row locks for concurrent taps, JSON backup/restore
- [x] Tests on PGlite (85 unit/API + 8 e2e pass)
- [x] Connected to Supabase (session pooler), demo data loaded, concurrency smoke test passed

### Counter role (user request, 2026-12-14, D-16)
- [x] Waiter + Cashier merged into one Counter role and screen; migration, old backups, redirects; tests and docs updated

### M7 Customer screens restyle (user request, 2026-12-12)
- [ ] Visual design approved (concept: phone as order pad, chit, kitchen rail, receipt)
- [ ] Build: tokens + fonts, header, menu, cart chit + tear-off, orders rail + stamps, bill receipt, thank-you, invalid/loading
- [ ] QA: phone screenshots, reduced motion, keyboard, contrast, slow-3G load; unit + e2e green

## Known issues
- Not yet checked on real hardware: slow-3G load time on a phone (NFR-6), beep heard on a tablet (FR-33), reading the station screen from 2 m (NFR-10), printing a receipt and the QR sheet on paper.
- Cosmetic: screens hide a size only when it is named "Regular"; a single-size item with another size name (e.g. "2 pcs") shows it. Fine for the demo menu.

## Session log
- 2026-12-14: User asked for one Counter role instead of Waiter and Cashier: orders arrive at the counter, it confirms them and they go to the stations, and it takes payment (D-16). Roles are now COUNTER/STATION/ADMIN. New `/counter` screen with tabs Confirm, Ready to serve, Table calls, Tables & bills, New order, Cash closing, Sold out (built from the old waiter and cashier parts: `CounterOrders.tsx`, `CounterBills.tsx`, `CounterPage.tsx`). `/api/waiter/*` → `/api/counter/*`. Migration `0002_counter_role` converts existing accounts; restoring an older backup does the same (new test); `/waiter` and `/cashier` redirect. Demo account `counter` replaces `waiter` and `cashier`. Customer copy: "Call staff", "Waiting for the counter to confirm". REQUIREMENTS, DESIGN, DECISIONS, TEST_PLAN, README updated. 92 unit/API + 8 e2e pass; typecheck, lint, build clean. Not pushed yet.
- 2026-12-13 (2): User asked for one-click login buttons. They already exist (FR-72, shown when DEMO_MODE=true) but were invisible on the live site because /api still crashed: the PGlite bundle fix was committed but not pushed. Login page now says when the server cannot be reached instead of silently hiding the demo buttons. 91 unit/API + 8 e2e pass; typecheck, lint clean.
- 2026-12-13: Made `.env.vercel` (gitignored) for Vercel's Import .env: DATABASE_URL on transaction pooler 6543 (connection tested), new SESSION_SECRET and CRON_SECRET, Supabase URL/key, DEMO_MODE=true. User imported it; pages loaded but every /api call failed with FUNCTION_INVOCATION_FAILED, so no demo buttons. Cause: esbuild inlined client.ts's dynamic `import('./pglite.js')` and hoisted `@electric-sql/pglite` imports (marked external) to the top of the bundle; Vercel's function folder has no node_modules, so it crashed on load (the earlier local simulation found node_modules up the tree). Fix: build plugin swaps `./pglite.js` for a stub. Verified by running the bundle alone in an empty folder against Supabase: health 200, /api/auth/options lists demo accounts. ESLint now ignores `.vercel/`. 91 unit/API pass; typecheck, lint clean.
- 2026-12-12 (6): Vercel showed 404 (output was in dist/web) and the app's server design (Socket.IO, timers, disk) cannot run on Vercel. User: Vercel only, no other host (saved to memory, D-15). Rebuilt for Vercel: Build Output API via `npm run vercel-build` (vercel.json): static web app, API bundled by esbuild into one function (`server/vercel.ts`, bom1), SPA routing, helmet headers on pages, daily cron. Socket.IO replaced by Supabase Realtime broadcast with HMAC channel names from `GET /api/live`; 3 s polling fallback. Backups stored in a new `backups` table (migration 0001, applied to Supabase by `db:migrate`), `/api/cron/backup` with CRON_SECRET, `db:restore -- latest`. Migrations run at build. Checks: 91 unit/API + 8 e2e pass; local Vercel simulation of the bundled function on the transaction pooler (cold start 227 ms, SPA routes, login, roles, order, Realtime message received); Chrome with Realtime: new order on the waiter screen in 0.7 s, no CSP blocks. Demo data reset afterwards.
- 2026-12-12 (5): User added DATABASE_URL; it failed because the password's `#` was not percent-encoded (URL fragment). Encoded it in .env; `openDb` now explains this mistake. `db:reset` loaded the demo into Supabase (migration correctly skipped). Smoke test on Supabase with real concurrency: two phones at once → one visit; same key ×5 → one order; three confirms at once → one 200; two tables paid at once + a double tap → bills 1, 2 and one 409. Server started on Supabase (health, logins, menu OK). 85 unit/API pass.
- 2026-12-12 (4): User asked to move the database to their Supabase project via the Supabase MCP and chose the full switch. SQLite → PostgreSQL (D-14): pg schema with RLS on every table, migration `0000_init` applied to Supabase project "resturant" (ap-south-1) through the MCP plus the Drizzle bookkeeping row; postgres.js for Supabase, PGlite for tests/e2e/offline dev (`DATABASE_URL` unset → `data/pglite`). All services/routes async; status changes lock their rows, visit opening locks the table, idempotent orders lock the device, bill numbers and cash closing use advisory locks; unique-violation check now Postgres 23505. Backups are JSON exports with `npm run db:restore`. Tests clone a seeded PGlite template per worker. 85 unit/API + 8 e2e pass; typecheck, lint, build clean. Supabase advisors: only expected INFO (RLS no policy, unindexed FKs at demo scale) plus a WARN on `public.rls_auto_enable()` which the app did not create; left for the user.
- 2026-12-12 (3): Installed the anatomy, awwwards and jury skills. User asked to restyle the app's customer screens to an award-site standard. Wrote the proposed visual design (three concepts, picked "phone as order pad") into DESIGN.md; waiting for approval before building.
- 2026-12-12 (2): E2E for cashier/admin (cancel with reason, unserved warning, cash closing, audit filter, sold-out live, price change keeps bill, rebrand live, QR regenerate, staff deactivation, waiter order for table, late highlight, print layout); each e2e test starts from a demo reset. Security/quality review: fixed per-IP customer rate limits that would have capped a whole restaurant behind one Wi-Fi IP (D-11, found by new load test), customer bill no longer shows staff names (D-12), CSP upgrade-insecure-requests only in production so plain-http Wi-Fi demos load (D-13), money sums via `shared/money.ts`, `ws` advisory fixed (npm audit clean), login limit configurable (`LOGIN_LIMIT_PER_MINUTE`, default 10). README demo guide (FR-73) and restore steps; TEST_PLAN filled. Production build smoke-tested in Chrome. 81 unit/API + 8 e2e pass.
- 2026-12-12: Found the full API (customer, waiter, station, cashier, admin, Socket.IO, daily backups) written but uncommitted and unlogged from an earlier session; 79 tests passed, so committed it. Built all web screens: customer phone (menu, sizes, cart, idempotent place order, live status, cancel, call waiter/bill, bill, feedback + Google link, branding), waiter (confirm/reject, ready → served, calls, order for a table), station (big cards, delay highlight, sound after Start), cashier (tables grid, bill, cancel/discount with reason, pay cash/card with unserved warning, print receipt, cash closing, sold-out), admin (menu & sizes, categories, stations, tables & QR print sheet/regenerate, staff, settings & branding, demo reset, daily report, audit log, feedback). E2E: full slice scan → paid → feedback, reject + customer cancel, invalid code. 79 unit/API + 5 e2e pass; build OK.
- 2026-12-11: `shared/money.ts` (half-up rounding, line totals, discounts, `computeBill`, `formatPKR`), `shared/orders.ts` (order line input: qty 1-20, note ≤140, ≤50 lines), `server/services/pricing.ts` (`priceOrder`: menu prices + snapshots, rejects sold-out/inactive, ignores client prices). D-10: bills are recomputed from current lines. 40 unit/API tests pass; typecheck and lint clean.
- 2026-12-10 (2): Design approved (D-6). Skeleton committed. DB: schema, migration `0000_init`, `openDb` (WAL, foreign keys, auto-migrate), demo seed + reset with tests; server auto-seeds an empty DB in demo mode. Added `discounts.amount` and `payments.bill_no` to match DESIGN.md. Then staff auth: signed httpOnly cookie sessions (hash stored), `requireRole` guard, rate-limited login, common error shape, login page with demo buttons, placeholder role screens; Playwright set up (D-9). M1 done. 16 unit/API + 2 e2e tests pass.
- 2026-12-10: New project (dine-in restaurant management web app, sales demo for restaurant owners). User supplied the full spec and answered the open questions (no tax, sizes yes, small scale, confirm every new phone). Requirements approved. Wrote the plan and DESIGN.md; waiting on design approval.

## Summary of earlier work
