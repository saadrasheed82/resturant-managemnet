# Restaurant Manager (demo)

Dine-in restaurant management web app: customers order by scanning a table QR code;
counter (orders + payment), station (kitchen) and admin screens update live. Currency: PKR.

## Requirements
- Node.js 24+ (developed on Node 26)

## First run
```bash
npm install
cp .env.example .env      # then set SESSION_SECRET to a long random string
                          # and DATABASE_URL to your Supabase "Session pooler" URI
                          # (without it, the app uses a local PGlite database in data/pglite)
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
| `npm run db:backup` | Write a database backup now (the server also writes one daily) |
| `npm run db:restore -- <file or latest>` | Replace everything in the database with a backup |
| `npm run db:migrate` | Apply pending database migrations (the Vercel build does this) |
| `npm run vercel-build` | What Vercel runs: build, migrate, package into `.vercel/output` |
| `npm run db:generate` | Create a migration after changing `server/db/schema.ts` |

## Demo data
With `DEMO_MODE=true`, a new database is filled automatically with a demo restaurant: 4 stations, 23 menu items, tables T1–T10.
Staff usernames: `admin`, `counter`, `grill`, `karahi`, `pizza`, `drinks`. Password for all: `demo1234` (demo only).

## Demo guide: showing the app to a restaurant owner (about 10 minutes)

**Before the meeting**
1. `npm run db:reset` for a clean restaurant, then `npm run dev` (or `npm run build` + `npm start`, served on :3000).
2. Log in as **Admin → Settings**: type the owner's restaurant name, paste their logo link and pick their colour. Add their Google review link.
3. **Admin → Tables & QR**: set "Address customers' phones open" to this PC's Wi-Fi address (e.g. `http://192.168.1.20:5173`) and print the QR sheet, or just keep the T1 code on screen.
4. Open browser windows side by side: **Counter** and **Grill** (station), and keep your phone ready. On the station window tap **Start** once so it can beep.

**The story to tell**
1. *The customer* — scan T1's code with your phone (or hand it to the owner). Their own branding appears. Pick Chicken Tikka, a Medium pizza with a size, add a note "less spicy", place the order. Point out: no app to install, no login.
2. *Abuse guard* — the order waits for the counter. On the **Counter** window, tap **Confirm**; the items go to their stations. Explain: every new phone's first order is checked, so a photographed QR code cannot run up a stranger's bill.
3. *The kitchen* — the **Grill** screen beeps and shows only grill items in big text. Tap **Start preparing**, then **Ready**. The phone updates by itself. Mention the red "late" highlight after the station's time limit.
4. *Serving* — Counter → **Ready to serve** → **Served**.
5. *Order more* — order a drink from the phone: it now goes straight to the Drinks station (trusted phone).
6. *The bill* — tap **Request bill** on the phone. The **Counter** sees the red "Bill requested" badge. Open **Tables & bills**, open the table, give a 10% discount (a reason is required and logged), take **Cash**, print the receipt.
7. *After paying* — the phone shows the feedback form and the Google review button.
8. *For the owner* — **Admin → Daily report** (cash vs card, discounts, best sellers), **Audit log** (who cancelled or discounted what, and why), **Cash closing** (expected vs counted cash). Toggle an item **Sold out** and show it greys out on the phone instantly.

**After the meeting:** Admin → Settings → **Reset demo data** (or `npm run db:reset`).

## Backups and restore (NFR-9)
Every day at 04:30 (Karachi) Vercel Cron makes the app store a backup of all data in its `backups` table, keeping the last 14. When the server runs locally (`npm start`) it does the same on a timer. `npm run db:backup` also downloads a backup file to `data/backups/`.

To restore: `npm run db:restore -- latest` (newest stored backup) or `npm run db:restore -- data/backups/restaurant-<date>.json`. Either replaces everything in the database `DATABASE_URL` points at; open screens catch up by themselves.

## Deploy on Vercel (D-15)
The repository is ready for Vercel: `vercel.json` runs `npm run vercel-build`, which builds the web app, applies database migrations and packages the API as a Vercel Function in the Mumbai region (next to the Supabase database).

1. In the Vercel project, **Settings → Environment Variables** (Production), add:

   | Name | Value |
   |---|---|
   | `DATABASE_URL` | Supabase **Transaction pooler** URI (Connect button, port **6543**), password filled in, `#` written as `%23` |
   | `SESSION_SECRET` | a long random string (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`), not the one in your local .env |
   | `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
   | `SUPABASE_ANON_KEY` | the project's publishable key (`sb_publishable_...`) |
   | `CRON_SECRET` | another long random string (used by the daily backup) |
   | `DEMO_MODE` | `true` for a sales demo (one-click logins, demo reset), otherwise `false` |

2. **Settings → Build and Deployment**: leave Framework Preset, Build Command and Output Directory on their defaults; `vercel.json` overrides them.
3. Redeploy (Deployments → ⋯ → Redeploy). Open the site, log in, place an order: staff screens update within a second.
