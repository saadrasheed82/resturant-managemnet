# Design

## Stack and reasons

| Part | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | One language for front and back end; types catch money and status mistakes early |
| Server | Node.js + Fastify | Fast, simple, built-in request validation |
| Validation | Zod (shared between server and web) | One definition of each request shape; the server rejects anything malformed |
| Database | SQLite through Drizzle ORM | No database server to install (none is on this PC), a single file, easy demo reset. Drizzle can switch to PostgreSQL when a real restaurant goes live |
| Live updates | Socket.IO | Pushes changes to screens within a second and reconnects on its own on weak Wi-Fi/mobile data |
| Web app | React + Vite + Tailwind CSS | Quick to build a polished, mobile-first UI; one app holds all role screens |
| Passwords | bcryptjs (pure JavaScript) | Safe hashing with nothing to compile on Windows |
| QR codes | `qrcode` package | Generates printable codes in the browser/server |
| Tests | Vitest (logic + API), Playwright (end-to-end flows) | Standard, free, fast |
| Hosting (later, phase 8) | One small Node host with a persistent disk (options compared at release) | One process serves the API, sockets and the web app |

Exact library versions are pinned at setup (phase 4) after checking the current releases.

## Architecture

One server process serves everything. The browser app decides which screens to show by role, but **the server enforces every permission**.

```mermaid
flowchart LR
  subgraph Phones
    C[Customer browser<br/>/t/:tableToken]
  end
  subgraph Staff devices
    W[Waiter]:::s
    S[Station]:::s
    K[Cashier]:::s
    A[Admin]:::s
  end
  C -- HTTPS JSON + device key --> API
  W & S & K & A -- HTTPS JSON + session cookie --> API
  API[Fastify API<br/>validation, pricing, permissions, audit] --> DB[(SQLite via Drizzle)]
  API -- "changed" events --> IO[Socket.IO rooms]
  IO -. push .-> C & W & S & K & A
classDef s fill:#eef
```

**How live updates work:** after any change, the server sends a small "something changed" event to the affected rooms (`session:<id>`, `station:<id>`, `waiters`, `cashiers`, `admins`). Screens then re-fetch their data over normal HTTP. The database stays the only source of truth. A screen that missed events, for example after its connection dropped, simply re-fetches when it reconnects.

**Folder layout (single repository):**
```
server/   API routes, services (pricing, orders, billing), db schema, seed, sockets
web/      React app: customer/, waiter/, station/, cashier/, admin/, shared components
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
| staff | id, name, username (unique), password_hash, role (WAITER/CASHIER/STATION/ADMIN), station_id (station staff only), active |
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
  AWAITING --> NEW: waiter/cashier confirms
  AWAITING --> CANCELLED: customer cancels / staff rejects
  NEW --> PREPARING: station
  PREPARING --> READY: station
  READY --> SERVED: waiter
  NEW --> CANCELLED: cashier/admin + reason
  PREPARING --> CANCELLED: cashier/admin + reason
  READY --> CANCELLED: cashier/admin + reason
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
| POST /api/public/calls `{type}` | Call waiter / request bill |
| POST /api/public/feedback `{rating, comment}` | Only after the bill is paid, once |

**Staff (httpOnly, SameSite=Strict session cookie)**
| Area | Endpoints (role) |
|---|---|
| Auth | POST /api/auth/login, POST /api/auth/logout, GET /api/auth/me; GET /api/auth/options (restaurant name, demo mode, demo accounts); POST /api/auth/demo-login `{username}` (only when demo mode is on; 404 otherwise) |
| Waiter | GET /api/waiter/pending, POST /api/orders/:id/confirm, POST /api/orders/:id/reject `{reason}`, GET /api/waiter/ready, POST /api/items/:id/served, GET/POST /api/calls(/:id/done), POST /api/staff-orders `{tableId, idempotencyKey, items}` (waiter, cashier, admin) |
| Station | GET /api/station/items (own station only), POST /api/items/:id/status `{PREPARING or READY}` |
| Cashier | GET /api/cashier/tables, GET /api/sessions/:id/bill, POST /api/items/:id/cancel `{reason}`, POST /api/sessions/:id/discounts, POST /api/sessions/:id/pay `{method}`, GET/POST /api/cash-closing (cashier, admin) |
| Admin | CRUD /api/admin/{categories, items, sizes, stations, tables, staff}; POST /api/admin/tables/:id/regenerate-qr; PATCH /api/admin/settings; GET /api/admin/reports/daily?date=; GET /api/admin/audit?filters; GET /api/admin/feedback; POST /api/admin/demo-reset (demo mode only) |
| Sold-out | POST /api/items/:id/sold-out `{soldOut}` (cashier, admin) |

**Socket.IO:** customers join `session:<id>` after authenticating with their device key; staff join rooms by role, and station staff join their own station's room only. The only event is `changed { scope }`, after which the client re-fetches.

## Screens and flows

| Role | Screens |
|---|---|
| Customer (mobile) | Menu (category tabs, item cards, size picker, sold-out badge) → Cart (qty, notes) → Order status (per-item badges, live) → Bill → Feedback + Google review link. Always-visible buttons: Call waiter, Request bill |
| Waiter (phone/tablet) | Tabs: Confirm (pending orders) · Ready to serve · Table calls · New order for table. Badge counts on tabs |
| Station (tablet/TV) | Big cards, oldest first, grouped by order/table; tap to Preparing → Ready; red border + timer when delayed; sound on new item; "Start" button to allow sound |
| Cashier (desktop) | Open tables grid with totals · Bill detail (cancel line, discount, mark Paid cash/card, print) · Cash closing |
| Admin (desktop) | Menu & sizes · Categories · Stations · Tables & QR print sheet · Staff · Settings & branding · Daily report · Audit log · Feedback · Demo reset |
| Login | Username/password; in demo mode, one-click buttons for each role |

Main happy path (the demo script):
```mermaid
sequenceDiagram
  actor Cu as Customer phone
  participant Sv as Server
  actor Wa as Waiter
  actor St as Station
  actor Ca as Cashier
  Cu->>Sv: scan QR, join, place order
  Sv-->>Wa: pending order
  Wa->>Sv: confirm (logged)
  Sv-->>St: items for grill / pizza / drinks
  St->>Sv: Preparing → Ready
  Sv-->>Wa: ready items
  Wa->>Sv: Served
  Cu->>Sv: request bill
  Ca->>Sv: mark Paid (cash) (logged) → session closed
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
- **Audit:** the audit row is written in the **same database transaction** as the action. If the action fails, no log is written, and an action never succeeds without its log.
- **Errors:** customers see friendly messages (sold out, visit ended, connection lost — retrying). Staff see clear reasons. Unexpected errors are logged on the server, and only a generic message reaches the user.
- **Concurrency:** confirm, pay and status changes check the current status inside a transaction. If two waiters tap Confirm at once, the second one gets "already confirmed".

## Requirement → design map
| Requirements | Where |
|---|---|
| FR-1, 12, A-2..A-5 | Table session and phone rules; device table |
| FR-2..4, 59, NFR-1, 2 | Pricing service, item_size, order_item snapshots, money rules |
| FR-5 | Duplicate-order protection |
| FR-6, 9, 21, 22, 30–33, NFR-7 | Statuses, Socket.IO rooms, station/waiter screens |
| FR-7, 20, 41, 42, 56 | State machine, permissions, audit in transaction |
| FR-40–45, 55 | payment, discount, cash_closing, business_date |
| FR-50–58 | Admin endpoints and screens |
| FR-60, NFR-3, 4, 5 | Security section |
| FR-70–73 | Seed script, demo-login, demo-reset, settings.demo_mode |

**Approved by user:** yes (2026-12-10)
