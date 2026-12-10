# Project: Restaurant management (working name)

Dine-in restaurant management web app: QR table ordering, waiter/station/cashier/admin screens, PKR.

Use the software-engineer skill for all work in this project.
At the start of a session, review the progress below and report where things stand.
After each finished task, update docs/PROGRESS.md.

## Commands
- Run (dev): `npm run dev` (API :3000 + Vite :5173)
- Test: `npm test` (Vitest); `npm run e2e` (Playwright)
- Lint/types: `npm run lint`, `npm run typecheck`
- Build/prod: `npm run build` then `npm start`

## Conventions
- Money is integer PKR; all money maths goes through `shared/money.ts`.
- Server decides prices, totals, statuses, permissions. Never trust the client.
- Every confirm/reject/cancel/discount/payment writes an audit row in the same transaction.
- npm blocks install scripts by default here; better-sqlite3 works without them (prebuilt).

## Project state
@docs/PROGRESS.md
