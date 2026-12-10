# Test plan

| Requirement | Test (type, file or manual steps) | Result | Date |
|---|---|---|---|
| FR-1 | | Not run | |
| FR-60 | Unit/API: `server/routes/auth.test.ts` (login, wrong password, logout, tampered cookie, deactivated staff, rate limit, waiter → cashier endpoint = 403). E2E: `tests/e2e/login.spec.ts` | Pass | 2026-12-10 |
| FR-70 | Unit: `server/db/seed.test.ts` (stations, 10 tables, 20+ items with sizes, one account per role) | Pass | 2026-12-10 |
| FR-71 | Unit: `server/db/seed.test.ts` (reset wipes activity, ids restart); manual: `npm run db:reset` twice | Pass (command only; admin button in M6) | 2026-12-10 |
| FR-72 | API: `auth.test.ts` (demo on/off). E2E: `login.spec.ts` one-click Grill login | Pass | 2026-12-10 |
| NFR-3 | API: only a hash of the session token is stored; bcrypt passwords; httpOnly + SameSite=Strict cookie (secure in production) | Pass (HTTPS checked at deploy) | 2026-12-10 |
| NFR-4 | Unit: QR tokens ≥ 128 bits and unique (`seed.test.ts`); session tokens 256-bit | Pass | 2026-12-10 |
