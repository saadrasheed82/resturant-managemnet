# Test plan

Test files: API/unit tests in `server/**/*.test.ts` and `shared/*.test.ts` (Vitest, `npm test`); browser tests in `tests/e2e/*.spec.ts` (Playwright with Chrome, `npm run e2e`). Abbreviations: **flow** = `server/routes/flow.test.ts`, **admin** = `server/routes/admin.test.ts`, **auth** = `server/routes/auth.test.ts`, **E2E-flow** = `tests/e2e/flow.spec.ts`, **E2E-admin** = `tests/e2e/admin.spec.ts`.

| Requirement | Test (type, file or manual steps) | Result | Date |
|---|---|---|---|
| FR-1 | flow: valid code gives a device key, bad code refused, regenerated code stops working. E2E-flow: invalid code message; E2E-admin: old code after "New code" | Pass | 2026-12-12 |
| FR-2 | flow: menu shows sold-out items; sold-out and unknown items rejected by the server. E2E-admin: sold-out item has no Add button on the phone | Pass | 2026-12-12 |
| FR-3 | E2E-flow: add, size picker, quantity, note; cart total equals the server's price (Rs 2,800) | Pass | 2026-12-12 |
| FR-4 | flow: "server prices the order and ignores client prices"; `pricing.test.ts` | Pass | 2026-12-12 |
| FR-5 | flow: same idempotency key → one order (customer and staff orders); load test: 15 double taps → 15 orders | Pass | 2026-12-12 |
| FR-6 | E2E-flow: Confirmed / Preparing / Served appear on the phone live; `realtime.test.ts` | Pass | 2026-12-12 |
| FR-7 | flow: cancel only while waiting and only own orders. E2E-flow: customer cancels; button gone afterwards | Pass | 2026-12-12 |
| FR-8 | flow: confirmed phone's next order goes to stations. E2E-flow: second order "sent to the kitchen" | Pass | 2026-12-12 |
| FR-9 | flow: one open call per type per table. E2E-flow: Request bill → counter badge | Pass | 2026-12-12 |
| FR-10 | flow: customer bill equals the counter bill (staff name hidden, D-12). E2E-flow: phone and counter totals match after a discount | Pass | 2026-12-12 |
| FR-11 | E2E-flow: after Paid the phone shows feedback and the Google link, feedback sent; flow: feedback before payment refused | Pass | 2026-12-12 |
| FR-12 | flow: paid visit kills the phone key. E2E-flow: old key gets 410 | Pass | 2026-12-12 |
| FR-20 | flow: confirm (logged, trusts phone), reject needs a reason and shows to customer. E2E-flow: confirm and reject | Pass | 2026-12-12 |
| FR-21 | flow; E2E-flow: Ready to serve → Served | Pass | 2026-12-12 |
| FR-22 | flow: handled clears the call for everyone | Pass | 2026-12-12 |
| FR-23 | flow: staff order confirmed at once, logged, idempotent. E2E-admin: Counter → New order for T9 reaches the grill screen | Pass | 2026-12-12 |
| FR-30 | flow: each station sees only its own items. E2E-flow: pizza not on the grill screen | Pass | 2026-12-12 |
| FR-31 | flow: forward one step at a time only. E2E-flow | Pass | 2026-12-12 |
| FR-32 | E2E-admin: grill limit set to 1 min; after it passes the card is marked late and the header counts "1 late" | Pass | 2026-12-12 |
| FR-33 | E2E-admin: Start button turns sound on. Hearing the beep on a real tablet | Pass (button); sound not yet checked by ear | 2026-12-12 |
| FR-40 | flow: running totals. E2E-flow: counter total | Pass | 2026-12-12 |
| FR-41 | flow: reason required, logged, counter/admin only. E2E-admin: cancel button disabled without a reason; audit log shows it | Pass | 2026-12-12 |
| FR-42 | flow: station cannot pay; paid closes the visit. E2E-flow | Pass | 2026-12-12 |
| FR-43 | E2E-admin: in print mode only the receipt shows (screen bill and header hidden). Paper print on a real printer | Pass (layout); paper not tried | 2026-12-12 |
| FR-44 | flow: counted vs expected. E2E-admin: cash closing saved | Pass | 2026-12-12 |
| FR-45 | flow: unserved warning. E2E-admin: Mark paid disabled until "Charge for unserved items" is ticked | Pass | 2026-12-12 |
| FR-50 | admin: item with sizes, price change logged. flow + E2E-admin: price change after ordering leaves the bill unchanged | Pass | 2026-12-12 |
| FR-51 | flow; E2E-admin: sold-out reaches the phone live | Pass | 2026-12-12 |
| FR-52 | admin (stations); E2E-admin changes a station's late limit | Pass | 2026-12-12 |
| FR-53 | admin: new table gets a 128-bit code; E2E-admin: regenerate kills the old code. Printing the QR sheet and scanning it with a phone | Pass (codes); printed sheet not tried | 2026-12-12 |
| FR-54 | admin + E2E-admin: deactivated staff logged out and cannot log in; password reset | Pass | 2026-12-12 |
| FR-55 | admin: report matches paid bills. E2E-admin: report shows | Pass | 2026-12-12 |
| FR-56 | admin: audit listed and filtered. E2E-admin: filter by action | Pass | 2026-12-12 |
| FR-57 | admin: rebrand + validation. E2E-admin: name changes on the phone live | Pass | 2026-12-12 |
| FR-58 | admin: feedback listed | Pass | 2026-12-12 |
| FR-59 | E2E-flow: size picker, bill line shows size and price | Pass | 2026-12-12 |
| FR-60 | auth: login, wrong password, logout, tampered cookie, deactivated staff, rate limit, station → counter endpoint = 403; old backups restore Waiter/Cashier as Counter. E2E: `login.spec.ts` | Pass | 2026-12-12 |
| FR-70 | `seed.test.ts` | Pass | 2026-12-10 |
| FR-71 | `seed.test.ts`; admin: demo reset in demo mode only | Pass | 2026-12-12 |
| FR-72 | auth (demo on/off); E2E `login.spec.ts` | Pass | 2026-12-12 |
| FR-73 | README "Demo guide" | Done | 2026-12-12 |
| NFR-1 | `money.test.ts` (rounding, caps, integers only); code review: money sums go through `shared/money.ts` | Pass | 2026-12-12 |
| NFR-2 | flow + E2E-admin: price change after ordering | Pass | 2026-12-12 |
| NFR-3 | auth: hashed session tokens, bcrypt, httpOnly SameSite=Strict cookie, secure in production | Pass (HTTPS checked at deploy) | 2026-12-12 |
| NFR-4 | `seed.test.ts`, admin: tokens ≥128 bits; device keys 128-bit | Pass | 2026-12-12 |
| NFR-5 | `load.test.ts`: one phone spamming gets 429, a neighbour on the same IP is not blocked (D-11) | Pass | 2026-12-12 |
| NFR-6 | Production build: JS 150 KB gzipped, CSS 7 KB. Slow-3G timing on a real phone | Not run (needs a phone) | |
| NFR-7 | `realtime.test.ts` (who is signalled, secret channels, broadcast payload, CSP); E2E with 3 s polling; Chrome check with Supabase Realtime: 0.7 s order → waiter (now counter) screen | Pass | 2026-12-12 |
| NFR-8 | `load.test.ts`: 15 tables order at once (with double taps) while 10 staff screens refresh: no errors, no duplicates, < 5 s | Pass | 2026-12-12 |
| NFR-9 | `realtime.test.ts`: file backup restores into an empty database (types, JSON, ids continue); daily backups kept in the database (14) and restored with `latest`; cron endpoint needs CRON_SECRET | Pass | 2026-12-12 |
| NFR-10 | Design: item names 36 px bold, white on dark, red ring when late. Reading from 2 m on a real screen | Not run (needs the screen) | |
