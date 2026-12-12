# Project: Restaurant management (working name)

Dine-in restaurant management web app: QR table ordering, waiter/station/cashier/admin screens, PKR.

Use the software-engineer skill for all work in this project.
At the start of a session, review the progress below and report where things stand.
After each finished task, update docs/PROGRESS.md.

## Commands
- Run (dev): `npm run dev` (API :3000 + Vite :5173)
- Test: `npm test` (Vitest); `npm run e2e` (Playwright)
- Lint/types: `npm run lint`, `npm run typecheck`
- Build/prod: `npm run build` then `npm start` (local); Vercel runs `npm run vercel-build`
- Hosting: Vercel ONLY, never anything else (user requirement, D-15). No long-running server features (WebSockets, timers, local disk) on the production path.

## Conventions
- Money is integer PKR; all money maths goes through `shared/money.ts`.
- Server decides prices, totals, statuses, permissions. Never trust the client.
- Every confirm/reject/cancel/discount/payment writes an audit row in the same transaction.
- npm blocks install scripts by default here; the database drivers (postgres, PGlite) are pure JS/WASM and need none.
- Database: PostgreSQL on Supabase (`DATABASE_URL` in .env); tests and e2e use local PGlite, never Supabase (D-14). New schema change: edit `server/db/schema.ts`, `npm run db:generate`, commit the migration; the server applies it at start.

## Project state
@docs/PROGRESS.md
