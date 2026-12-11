# Progress

**Phase:** 5. Implementation (M2 Core slice)
**Next step:** M2: customer join + menu + cart + place order, idempotent (FR-1..5).
**Blocked / waiting on user:** Nothing.

## Plan (milestones; each ends with something that runs)
Risks: (1) Native modules on Node 26 / Windows → choose pure-JS or prebuilt packages, verify at setup. (2) Phone browsers block autoplay sound → "Start" tap on station screen. (3) Weak restaurant Wi-Fi → idempotent orders + auto-reconnect + refetch. (4) Scope creep before the pitch → demo script (FR-73) drives priorities.

### M1 Setup
- [x] Git repo, folder layout, pinned dependencies, lint/format, Vitest, .env.example, README
- [x] DB schema + migrations + seed data (FR-70); `npm run db:reset` (FR-71 command part)
- [x] Staff login/logout, role guard, demo one-click login (FR-60, FR-72)

### M2 Core slice: scan → order → confirm → station → served → paid
- [x] Money helpers + pricing service with unit tests (NFR-1, 2)
- [ ] Customer join + menu + cart + place order, idempotent (FR-1..5)
- [ ] Waiter confirm/reject, device trust (FR-20, A-5)
- [ ] Station screen: own items, Preparing → Ready (FR-30, 31)
- [ ] Waiter ready list → Served (FR-21)
- [ ] Cashier open tables, bill, mark Paid → session closes (FR-40, 42, 12)
- [ ] Socket.IO live updates (FR-6, NFR-7)
- [ ] End-to-end test of the whole slice

### M3 Customer extras
- [ ] Order status view, order more, cancel before confirm (FR-6..8)
- [ ] Call waiter / request bill + waiter calls tab (FR-9, 22)
- [ ] Bill view, feedback + Google link (FR-10, 11)
- [ ] Waiter places order for a table (FR-23)

### M4 Cashier
- [ ] Cancel items + discounts with reason, audit (FR-41, 56)
- [ ] Printable bill, unserved-item warning (FR-43, 45)
- [ ] Daily cash closing (FR-44)

### M5 Admin
- [ ] Menu, categories, sizes, sold-out, stations (FR-50..52, 59)
- [ ] Tables + QR print sheet + regenerate (FR-53)
- [ ] Staff management (FR-54)
- [ ] Settings & branding (FR-57)
- [ ] Daily sales report, audit log, feedback list (FR-55, 56, 58)

### M6 Demo polish and release
- [ ] Station delay highlight + sound (FR-32, 33)
- [ ] Visual polish pass, demo reset (FR-71), demo guide (FR-73)
- [ ] Testing phase: TEST_PLAN filled, edge cases
- [ ] Security & quality review
- [ ] Deploy to a demo host (needs approval)

## Known issues

## Session log
- 2026-12-11: `shared/money.ts` (half-up rounding, line totals, discounts, `computeBill`, `formatPKR`), `shared/orders.ts` (order line input: qty 1-20, note ≤140, ≤50 lines), `server/services/pricing.ts` (`priceOrder`: menu prices + snapshots, rejects sold-out/inactive, ignores client prices). D-10: bills are recomputed from current lines. 40 unit/API tests pass; typecheck and lint clean.
- 2026-12-10 (2): Design approved (D-6). Skeleton committed. DB: schema, migration `0000_init`, `openDb` (WAL, foreign keys, auto-migrate), demo seed + reset with tests; server auto-seeds an empty DB in demo mode. Added `discounts.amount` and `payments.bill_no` to match DESIGN.md. Then staff auth: signed httpOnly cookie sessions (hash stored), `requireRole` guard, rate-limited login, common error shape, login page with demo buttons, placeholder role screens; Playwright set up (D-9). M1 done. 16 unit/API + 2 e2e tests pass.
- 2026-12-10: New project (dine-in restaurant management web app, sales demo for restaurant owners). User supplied the full spec and answered the open questions (no tax, sizes yes, small scale, confirm every new phone). Requirements approved. Wrote the plan and DESIGN.md; waiting on design approval.

## Summary of earlier work
