# Design

## Stack and reasons

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | One language for front and back end; types catch money and status mistakes early |
| Server | Node.js + Fastify | Fast, simple, built-in request validation |
| Validation | Zod (shared between server and web) | One definition of each request shape; the server rejects anything malformed |
| Database | PostgreSQL on Supabase through Drizzle ORM (D-14); PGlite (in-process Postgres) for tests and offline dev | Hosted, backed up, reachable from an online demo. Row Level Security on every table blocks Supabase's public API; only the server connects |
| Live updates | Supabase Realtime broadcast (D-15) | Pushes "changed" to screens within a second on Vercel, which cannot hold WebSockets; screens poll every 3 s if it is down |
| Web app | React + Vite + Tailwind CSS | Quick to build a polished, mobile-first UI; one app holds all role screens |
| Passwords | bcryptjs (pure JavaScript) | Safe hashing with nothing to compile on Windows |
| QR codes | `qrcode` package | Generates printable codes in the browser/server |
| Tests | Vitest (logic + API), Playwright (end-to-end flows) | Standard, free, fast |
| Hosting | Vercel only (D-15): static web app on the CDN, the API as one Node.js function in bom1 (Mumbai) | User requirement; next to the Supabase database |

Exact library versions are pinned at setup (phase 4) after checking the current releases.

## Architecture

One server process serves everything. The browser app decides which screens to show by role, but **the server enforces every permission**.

```mermaid
flowchart LR
  subgraph Phones
    C[Customer browser<br/>/t/:tableToken]
  end
  subgraph Staff devices
    W[Counter]:::s
    S[Station]:::s
    A[Admin]:::s
  end
  C -- HTTPS JSON + device key --> API
  W & S & A -- HTTPS JSON + session cookie --> API
  API[Fastify API<br/>validation, pricing, permissions, audit] --> DB[(PostgreSQL on Supabase via Drizzle)]
  API -- "changed" broadcast --> IO[Supabase Realtime channels]
  IO -. push .-> C & W & S & A
classDef s fill:#eef
```

**How live updates work:** after any change, the server broadcasts a small "something changed" message through Supabase Realtime to the affected channels: staff, the table's phones, or all (D-15). Screens then re-fetch their data over normal HTTP. The database stays the only source of truth. A screen that missed events, for example after its connection dropped, simply re-fetches when it reconnects.

**Folder layout (single repository):**
```
server/   API routes, services (pricing, orders, billing), db schema, seed, live updates, vercel.ts entry
web/      React app: customer/, staff/ (counter, station, login), admin/, shared components
shared/   Zod schemas, enums, money helpers used by both
tests/    end-to-end (Playwright)
```

## Data model

All money is an **integer number of rupees** (A-6). All times are stored in UTC and shown in Asia/Karachi time.

```mermaid
erDiagram
  STATION ||--o{ MENU_ITEM : prepares
  CATEGORY ||--o{ MENU_ITEM : groups
  MENU_ITEM ||--|{ ITEM_SIZE : "has 1+ prices"
  DINING_TABLE ||--o{ TABLE_SESSION : hosts
  DINING_TABLE ||--o{ DEVICE : scanned_by
  TABLE_SESSION ||--o{ DEVICE : joined_by
  TABLE_SESSION ||--o{ ORDER : contains
  ORDER ||--|{ ORDER_ITEM : lines
  TABLE_SESSION ||--o{ DISCOUNT : has
  TABLE_SESSION ||--o| PAYMENT : closed_by
  TABLE_SESSION ||--o{ TABLE_CALL : raises
  TABLE_SESSION ||--o| FEEDBACK : gets
  STAFF ||--o{ AUDIT_LOG : performs
```

| Table | Key fields |
|---|---|
| settings (1 row) | restaurant_name, logo_url, accent_color, business_day_cutoff (default 04:00), google_review_url, demo_mode |
| staff | id, name, username (unique), password_hash, role (COUNTER/STATION/ADMIN; Waiter and Cashier merged into Counter by D-16), station_id (station staff only), active |
| staff_session | id = hash of cookie token, staff_id, expires_at |
| station | id, name, delay_minutes (default 15), active |
| category | id, name, sort_order, active |
| menu_item | id, category_id, station_id, name, description, image_url, sold_out, active, sort_order |
| item_size | id, menu_item_id, name (e.g. "Regular", "Large"), price, sort_order, active |
| dining_table | id, label, qr_token (unique, 128-bit random), active |
| table_session | id, table_id, status (OPEN/CLOSED), opened_at, closed_at. **At most one OPEN per table** (database partial unique index) |
| device | id, table_id, session_id (null until first order), key_hash, trusted (first order confirmed), created_at, expires_at |
| order | id, session_id, device_id or placed_by_staff_id, status (PENDING/CONFIRMED/REJECTED/CANCELLED), idempotency_key, confirmed_by, reject_reason, timestamps. **Unique (device_id, idempotency_key)** |
| order_item | id, order_id, menu_item_id, size_id, **name_snapshot, size_snapshot, unit_price snapshot**, station_id snapshot, qty, note, status, status timestamps, cancel_reason, cancelled_by |
| discount | id, session_id, order_item_id (null = whole bill), kind (AMOUNT/PERCENT), value, amount (computed), reason, staff_id |
| payment | id, session_id (unique), bill_no, total, method (CASH/CARD), staff_id, paid_at, business_date |
| table_call | id, session_id, type (WAITER/BILL), status (OPEN/DONE), handled_by. One OPEN per (session, type) |
| feedback | id, session_id (unique), rating 1–5, comment |
| cash_closing | id, business_date (unique), expected_cash, counted_cash, difference, staff_id, note |
| audit_log | id, at, staff_id, action, entity, entity_id, details (JSON). Insert-only |

### Statuses

```mermaid
stateDiagram-v2
  [*] --> AWAITING: customer order (untrusted phone)
  [*] --> NEW: trusted phone or staff order
  AWAITING --> NEW: counter confirms
  AWAITING --> CANCELLED: customer cancels / staff rejects
  NEW --> PREPARING: station
  PREPARING --> READY: station
  READY --> SERVED: counter
  NEW --> CANCELLED: counter/admin + reason
  PREPARING --> CANCELLED: counter/admin + reason
  READY --> CANCELLED: counter/admin + reason
```
Statuses only move along these arrows. The server refuses any other move, including skipping a step.

### Money rules (in `shared/money.ts`, unit-tested)
- line total = unit_price × qty
- line discount: a fixed amount, or `round(line_total × pct / 100)`, capped at the line total
- bill discount is applied after line discounts, with the same rounding and capping
- bill total = Σ non-cancelled lines − all discounts, never below 0
- Integer maths only. Rounding is half-up, done in one helper.

### Table session and phone rules (A-2 to A-5)
1. Scanning `/t/<qr_token>` calls `POST /api/public/join`. The server checks the token and creates a **device** with a random key, which is stored in the phone's browser. The server stores only a hash of the key.
2. If the table has an OPEN session, the device joins it. If not, the device stays unattached until it places an order. At that moment the server, in one transaction, joins the open session or opens a new one.
3. An order from an untrusted device is AWAITING. When staff confirm it, the device becomes trusted and later orders go straight to the stations.
4. Once a session closes, all its devices are dead, and any request from them gets "This table's visit has ended — scan the code again". Device keys also expire after 12 hours.
5. If the admin regenerates a table's QR token, the old printed code no longer works.

### Duplicate-order protection (FR-5)
The phone creates a random `idempotency_key` when the customer taps Place order, and sends the same key on every retry. The database has a unique constraint on (device, key), so a second request returns the existing order instead of creating a new one. The Place order button is also disabled while the request is in flight.

## Interfaces / API

All requests and responses are JSON, and every body is checked by a Zod schema. Errors look like `{ error: { code, message } }`.

**Customer (header `X-Device-Key`)**
| Method & path | Does |
|---|---|
| POST /api/public/join `{tableToken}` | Create device → `{deviceKey, table, session?}` |
| GET /api/public/menu | Categories, items, sizes, sold-out flags, branding |
| POST /api/public/orders `{idempotencyKey, items:[{sizeId, qty, note}]}` | Place order (server prices it) |
| POST /api/public/orders/:id/cancel | Only while AWAITING and only its own device |
| GET /api/public/session | My table's orders, item statuses, bill |
| POST /api/public/calls `{type}` | Call staff (type WAITER) / request bill |
| POST /api/public/feedback `{rating, comment}` | Only after the bill is paid, once |

**Staff (httpOnly, SameSite=Strict session cookie)**
| Area | Endpoints (role) |
|---|---|
| Auth | POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me; GET /api/auth/options (restaurant name, demo mode, demo accounts); POST /api/auth/demo-login `{username}` (only when demo mode is on; 404 otherwise) |
| Counter: orders | GET /api/counter/pending, POST /api/orders/:id/confirm, POST /api/orders/:id/reject `{reason}`, GET /api/counter/ready, POST /api/items/:id/served, GET/POST /api/calls(/:id/done), POST /api/staff-orders `{tableId, idempotencyKey, items}` (counter, admin) |
| Station | GET /api/station/items (own station only), POST /api/items/:id/status `{PREPARING or READY}` |
| Counter: bills | GET /api/tables, GET /api/sessions/:id/bill, POST /api/items/:id/cancel `{reason}`, POST /api/sessions/:id/discounts, POST /api/sessions/:id/pay `{method}`, GET/POST /api/cash-closing (counter, admin) |
| Admin | CRUD /api/admin/{categories, items, sizes, stations, tables, staff}; POST /api/admin/tables/:id/regenerate-qr; PATCH /api/admin/settings; GET /api/admin/reports/daily?date=; GET /api/admin/audit?filters; GET /api/admin/feedback; POST /api/admin/demo-reset (demo mode only) |
| Sold-out | POST /api/items/:id/sold-out `{soldOut}` (counter, admin) |

**Live channels:** `GET /api/live` returns the Supabase Realtime channel names a client may subscribe to: a phone (valid device key) gets its table's channel and the all channel, staff (valid session) get the staff channel and the all channel. Names are HMACs of SESSION_SECRET, so they cannot be guessed. The only event is `changed { scope }`, after which the client re-fetches. `GET /api/cron/backup` (Bearer CRON_SECRET) stores the daily backup.

## Screens and flows

| Role | Screens |
|---|---|
| Customer (mobile) | Menu (category tabs, item cards, size picker, sold-out badge) → Cart (qty, notes) → Order status (per-item badges, live) → Bill → Feedback + Google review link. Always-visible buttons: Call staff, Request bill |
| Counter (`/counter`, tablet/desktop; D-16) | Tabs: Confirm (pending orders) · Ready to serve · Table calls · Tables & bills (open tables grid with totals, bill detail: cancel line, discount, mark Paid cash/card, print) · New order for table · Cash closing · Sold out. Badge counts on tabs |
| Station (tablet/TV) | Big cards, oldest first, grouped by order/table; tap to Preparing → Ready; red border + timer when delayed; sound on new item; "Start" button to allow sound |
| Admin (desktop) | Menu & sizes · Categories · Stations · Tables & QR print sheet · Staff · Settings & branding · Daily report · Audit log · Feedback · Demo reset |
| Login | Username/password; in demo mode, one-click buttons for each role |

Main happy path (the demo script):
```mermaid
sequenceDiagram
  actor Cu as Customer phone
  participant Sv as Server
  actor Wa as Counter
  actor St as Station
  Cu->>Sv: scan QR, join, place order
  Sv-->>Wa: pending order
  Wa->>Sv: confirm (logged)
  Sv-->>St: items for grill / pizza / drinks
  St->>Sv: Preparing → Ready
  Sv-->>Wa: ready items
  Wa->>Sv: Served
  Cu->>Sv: request bill
  Wa->>Sv: mark Paid (cash) (logged) → session closed
  Sv-->>Cu: feedback form + Google review link
```

## Security and errors

- **Permissions:** every staff route declares the roles allowed, and a single check runs before the handler. Station staff can only touch items belonging to their own station.
- **Never trust the client:** prices, totals, statuses and station routing are all decided on the server. Any price the client sends is ignored.
- **Secrets:** the session secret and other settings come from `.env`, which is git-ignored. `.env.example` is provided.
- **Passwords:** stored as bcrypt hashes. Logins are rate-limited, and a deactivated staff member's sessions are deleted.
- **Tokens:** QR tokens and device keys are 128-bit random values. Only device-key hashes are stored.
- **Rate limits** on customer endpoints (orders, calls, join).
- **XSS:** React escapes everything it displays, notes and names are limited in length, and the raw-HTML option is never used.
- **CSRF:** staff cookies are SameSite=Strict, and the API only accepts JSON.
- **Concurrency:** a status change locks its row (`SELECT ... FOR NO KEY UPDATE`) inside its transaction, so two staff tapping at once cannot both succeed; the second waits and then sees the new status. Opening a visit locks the table row; bill numbers and cash closing use transaction advisory locks (D-14).
- **Audit:** the audit row is written in the **same database transaction** as the action. If the action fails, no log is written, and an action never succeeds without its log.
- **Errors:** customers see friendly messages (sold out, visit ended, connection lost — retrying). Staff see clear reasons. Unexpected errors are logged on the server, and only a generic message reaches the user.
- **Concurrency:** confirm, pay and status changes check the current status inside a transaction. If two counter screens tap Confirm at once, the second one gets "already confirmed".

## Requirement → design map
| Requirements | Where |
|---|---|
| FR-1, 12, A-2..A-5 | Table session and phone rules; device table |
| FR-2..4, 59, NFR-1, 2 | Pricing service, item_size, order_item snapshots, money rules |
| FR-5 | Duplicate-order protection |
| FR-6, 9, 21, 22, 30–33, NFR-7 | Statuses, Supabase Realtime channels, station/counter screens |
| FR-7, 20, 41, 42, 56 | State machine, permissions, audit in transaction |
| FR-40–45, 55 | payment, discount, cash_closing, business_date |
| FR-50–58 | Admin endpoints and screens |
| FR-60, NFR-3, 4, 5 | Security section |
| FR-70–73 | Seed script, demo-login, demo-reset, settings.demo_mode |

**Approved by user:** yes (2026-12-10)

## Customer screens: visual design (proposed 2026-12-12, waiting for approval)

Scope: the customer phone screens only (menu, size picker, cart, my orders, bill, thank-you/feedback, invalid code, loading). Staff screens keep their current look. `MenuBrowser` and `QtyStepper` are shared with the waiter's "order for a table" tab, so they get the new look there too; the waiter layout around them stays as it is.

### Brief
- Who sees it: diners at a table in a Pakistani dine-in restaurant, on their own phone, often a cheap Android on weak Wi-Fi, often in a dim room at night.
- Job: order without waiting for a waiter, see what is happening to the food, see the bill. Second job: impress restaurant owners during the sales pitch.
- Constraints: white-label (each owner sets name, logo and accent colour, FR-57), so the idea must come from the product, not from one restaurant. Menu loads in under 3 s on slow 3G (NFR-6). Existing e2e selectors (button names, texts, test ids) must keep working.

### Concepts considered
| | Idea | Anchor | Signature | O / F / Fe / P (P lower is better) |
|---|---|---|---|---|
| A. Material | The phone is the waiter's order pad. Your cart is a chit being written; placing the order tears it off and it goes to the kitchen rail, where it gets stamped as the food moves on | Restaurants here run on handwritten chits and kitchen order tickets; this app replaces exactly that paper | "Place order" tears the chit along its perforation and it flies to My orders, where it hangs on the rail and collects stamps | 4 / 5 / 4 / 2 |
| B. Place | Painted dhaba / truck-art menu boards | Pakistani street signage | menu items painted on as you scroll | 3 / 2 / 3 / 2 (clashes with fine-dining owners and with their own brand colour) |
| C. Formal | The table number is the identity: one giant numeral that fills with colour as your food gets ready | the table QR is the only thing that identifies a diner | table number fills as items progress | 4 / 4 / 5 / 3 |

**Pick A**: it fits best (the app literally replaces the paper chit), it survives rebranding, and it gives rules for every screen. From C we take the giant table number in the header, which is also the first thing a waiter writes on a chit.

### Concept card
```
Idea:        Your phone is the order pad: write a chit, tear it off, watch it on the kitchen rail.
Metaphor:    a restaurant's paper trail: menu card, order chit, kitchen ticket rail, printed receipt.
Signature:   tear-off. "Place order" tears the chit at the perforation and sends it up to My orders,
             where it hangs from the rail and gets stamped: Waiting, Confirmed, Preparing, Ready, Served.
Emotion:     calm and sure: "they've got my order".
Motion verb: tear, slide and stamp. Paper slides in and settles; stamps land with a short press.
Screenshot:  the rail: two chits hanging, one stamped READY in the restaurant's colour, giant table number above.
```

### Art direction
- **Palette** (dark table, white paper; the accent belongs to each restaurant):
  - `table` #15130F: ground, like a dark wooden table at night; easy on the eyes in a dim room.
  - `paper` #FFFFFF: menu, chits and receipt.
  - `ink` #141414: text on paper. `muted` #5F5B55: secondary text on paper (AA, about 6.5:1).
  - `line` rgba(20,20,20,.14): hairlines, dotted price leaders, perforations.
  - `accent`: the restaurant's colour from Settings (default #B45309). Used only for the main action, the cart count and stamps. Text on it is chosen automatically, white or black, whichever passes contrast, so any colour an owner picks stays readable.
- **Type** (self-hosted, Latin subset, about 60 KB in total):
  - Schibsted Grotesk (Google, OFL): restaurant name, item names, body. Warm, solid, readable on cheap screens.
  - Martian Mono (Google, OFL): everything a printer or a waiter's pen would put on paper: prices, quantities, table number, stamps, receipt lines. Tabular figures.
  - Caveat (Google, OFL), only for the customer's own notes ("less spicy") on the chit, as if the waiter wrote them. The browser only downloads it when a note is on screen.
  - Scale for 390 px: table number 4.5 rem mono, view titles 1.75 rem, item names 1.0625 rem, body 1 rem, meta 0.8125 rem. Display tracking -0.03 em.
- **Grid**: one column, 20 px side margins, everything hangs from two lines: the left margin and the price column on the right. Above 640 px the paper stays 560 px wide, centred on the table colour.
- **Shape**: paper has square corners plus its edge (perforated top on chits, zigzag bottom on the receipt). Buttons are fully round (pills). No other radii, no card shadows except one soft shadow under paper.
- **Motion** (CSS and the Web Animations API, no animation library, to keep the slow-3G budget): one ease, cubic-bezier(.2,.7,.2,1); small things 160 ms, paper 420 ms. Switching tabs uses the browser's View Transitions where available (paper slides between views instead of a hard cut). Reduced motion: no tear, no slides, instant state changes, everything visible.
- **Idle**: the screen is still at rest on purpose (it sits on a restaurant table, battery matters). The one living thing is real information: an item that is Preparing shows a slow ticking dot.
- **Emoji removed** everywhere on these screens (they look cheap and render differently on every phone); replaced by small line icons drawn in SVG and by type.

### Screens (phone, 390 px)
```
HEADER (on table colour)           MENU (paper sheet)                 CART = the chit
┌──────────────────────────┐       ┌──────────────────────────┐       ┌ ┄ ┄ ┄ perforation ┄ ┄ ┄ ┐
│ [logo] Lahori Dera       │       │ BBQ  Karahi  Pizza  ...  │◀sticky│ CHIT · TABLE T3          │
│                   TABLE  │       │──────────────────────────│       │ 2 × Chicken Tikka   1,300│
│                     T3   │◀mono  │ BBQ                      │       │     less spicy  ◀Caveat  │
│ (Call waiter)(Req. bill) │       │ Chicken Tikka ....  650 ⊕│       │ 1 × Mint Margarita    350│
└──────────────────────────┘       │ smoky, 4 pcs             │       │ [− 2 +] [note…]     [×]  │
                                   │ Seekh Kebab ....... 550 ⊕│       │ ─────────────────────────│
                                   │ Malai Boti   SOLD OUT    │       │ TOTAL           Rs 1,650 │
                                   └──────────────────────────┘       │ (   Place order · 1,650 )│
                                                                      └──────────────────────────┘
MY ORDERS = the rail                BILL = printed receipt            THANK YOU / INVALID CODE
═════════ rail ═════════            ┌──────────────────────────┐       receipt with a PAID stamp,
 ┌ chit #12 ─────────┐               │ LAHORI DERA · TABLE T3   │       five drawn stars, Google link.
 │ 2 × Tikka   READY │◀stamp         │ 2 Chicken Tikka   1,300  │       Invalid code: a chit stamped
 │ 1 × Lassi   PREP. │               │ Discount 10% · late −165 │       VOID with one line of help.
 └───────────────────┘               │ TOTAL          Rs 1,485  │       Loading: a blank chit
 ┌ chit #13 ──────────┐              └/\/\/\/\/\/\/\/\/\/\/\/\/\┘       printing in.
 │ WAITING FOR COUNTER │ (Cancel)
 └────────────────────┘
BOTTOM BAR: Menu · Cart (count) · My orders · Bill   (text + line icons, current tab underlined)
```

### Genericness check
A generic model would land on: white rounded cards with soft shadows, a coloured header, emoji category chips, coloured status pills. Changed: cards became paper with real edges on a dark table; status pills became stamps; prices are set like a menu card with dotted leaders; emoji became type and line icons; the header leads with the table number rather than a coloured banner.

### Award-site parts deliberately left out
No loader, no WebGL, no smooth-scroll library, no custom cursor: this is an app used one-handed at a table on slow Wi-Fi. The craft goes into type, paper, the tear-off and the stamps.
