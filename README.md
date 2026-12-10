# Restaurant Manager (demo)

Dine-in restaurant management web app: customers order by scanning a table QR code;
waiter, station (kitchen), cashier and admin screens update live. Currency: PKR.

## Requirements
- Node.js 24+ (developed on Node 26)

## First run
```bash
npm install
cp .env.example .env      # then set SESSION_SECRET to a long random string
npm run dev               # API on :3000, web app on http://localhost:5173
```
To open the customer menu from a phone, connect it to the same Wi-Fi and use the PC's local IP address, for example `http://192.168.1.20:5173`.

## Commands
| Command | Does |
|---|---|
| `npm run dev` | Run API and web app with live reload |
| `npm test` | Unit and API tests (Vitest) |
| `npm run e2e` | End-to-end browser tests (Playwright) |
| `npm run lint` / `npm run typecheck` | Code checks |
| `npm run build` then `npm start` | Production build and server |
| `npm run db:reset` | Erase the database and load the demo restaurant (demo reset) |
| `npm run db:generate` | Create a migration after changing `server/db/schema.ts` |

## Demo data
With `DEMO_MODE=true`, a new database is filled automatically with a demo restaurant: 4 stations, 23 menu items, tables T1–T10.
Staff usernames: `admin`, `cashier`, `waiter`, `grill`, `karahi`, `pizza`, `drinks`. Password for all: `demo1234` (demo only).

Project documents are in `docs/` (requirements, design, decisions, progress, test plan).
