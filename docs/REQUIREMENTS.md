# Requirements

## Goal and users

**Purpose: a sales demo.** The developer will show it to restaurant owners to win paid projects, so it must look polished, be easy to show on one laptop and one phone, and be easy to rebrand for each owner. It is still built properly, so it can become a real product.

A web app for running a **dine-in** restaurant. Customers order from their own phone by scanning a QR code on the table; staff confirm, prepare, serve and bill from their own screens. Currency is PKR.

| Role | Login | Purpose |
|---|---|---|
| Customer | No — identified by the table QR token | Browse menu, order, track status, call staff, request bill, give feedback |
| Counter | Yes | One front-of-house role (D-16, 2026-12-14): confirm orders so they go to the stations, serve ready items, answer table calls, order for a customer, bills, payments, cancellations/discounts, daily cash closing |
| Station staff | Yes, tied to one station | Prepare their station's items |
| Admin | Yes | Menu, stations, tables, QR codes, staff, reports, audit log; can do everything the counter can |

## Out of scope (v1)

- Home delivery, takeaway, online payments, payment gateways
- Customer accounts, loyalty, rewards
- Stock / ingredient tracking
- Multiple branches
- Printing kitchen tickets to thermal printers (screens only; bills and QR codes print from the browser)
- Working with no internet (offline mode)

## Assumptions (please confirm or correct)

- **A-1** One restaurant, one branch.
- **A-2** Each table has one permanent QR code with a random token (at least 128 bits). The admin can regenerate it, which makes the old printed code stop working.
- **A-3** A **table session** opens when the first order is placed and closes when the bill is marked Paid. Every phone that scans the code during an open session joins the same session and the same bill.
- **A-4** The phone gets a session key when it joins. After the session closes that key is dead, so it can never order again. Scanning the code again starts or joins the *current* session.
- **A-5** *Abuse guard (confirmed by user):* the first order from **every phone** in a session needs confirmation at the counter, not only the first order of the session. After that, the phone's orders go straight to the stations.
- **A-6** Prices are whole rupees (no paisa). Percentage discounts are rounded to the nearest rupee on the server.
- **A-7** No tax and no service charge (confirmed by user). Bill total = items − discounts.
- **A-8** Payments are taken in person. The counter records the method (**cash** or **card at the counter**) so the cash closing can count cash separately.
- **A-9** A "business day" ends at a time the admin sets (default 04:00), because restaurants often stay open past midnight.
- **A-10** An item counts as "delayed" when it is not Ready within a set number of minutes. Each station has its own limit (default 15).
- **A-11** Every counter login sees all tables. Tables are not assigned to particular staff.
- **A-12** The app is in English only in v1.
- **A-15** Small scale (confirmed by user): about 15 tables and 10 staff screens.
- **A-16** Items can have **sizes, each with its own price** (confirmed by user). Paid extras (such as extra cheese) are left out of v1.
- **A-13** Customers give no personal data. Feedback is anonymous: a 1–5 rating and an optional comment.
- **A-14** Screens update on their own within a few seconds. Nobody needs to refresh the page.

## Functional requirements

### Customer
| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-1 | Scanning a table QR opens that table's menu in the browser, with no login | Must | Valid token → menu for that table; invalid or regenerated token → "code not valid, ask staff" and no ordering |
| FR-2 | Menu shows categories, items, prices; sold-out items are visible but cannot be added | Must | Sold-out item has no add button; server rejects an order containing it even if the client sends it |
| FR-3 | Cart: add items, change quantities, add a note per line, remove lines | Must | Cart total matches the server's calculation before placing |
| FR-4 | Place order; the server calculates all prices and totals and ignores any prices sent by the client | Must | Tampered prices in the request have no effect on the stored bill |
| FR-5 | Double tap or retry must not duplicate an order | Must | Sending the same order request twice (same idempotency key) creates exactly one order |
| FR-6 | Order status view: each item shows Waiting confirmation / Confirmed / Preparing / Ready / Served / Cancelled | Must | Status changes made by staff appear on the phone within 5 s |
| FR-7 | Customer can cancel their own order only while it is still awaiting confirmation | Must | Cancel button gone after confirmation; server rejects late cancel attempts |
| FR-8 | Customer can order more during an open session | Must | Later orders from already-confirmed phones go straight to stations (see A-5) |
| FR-9 | "Call staff" and "Request bill" buttons | Must | Counter screen shows the call within 5 s; repeated taps don't flood (one open call per type per table) |
| FR-10 | Bill view: all lines with price at ordering time, discounts, total | Must | Matches the counter's bill exactly |
| FR-11 | After the bill is Paid, the phone shows a private feedback form **and** the Google review link to every customer, without filtering by rating and with no reward | Must | Link and form shown regardless of the rating chosen; Google link set by admin |
| FR-12 | A closed session's phone cannot order | Must | Ordering with an old session key is refused by the server |

### Counter: orders (was Waiter until D-16)
| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-20 | List of orders waiting for confirmation, oldest first; confirm or reject (with reason) | Must | Confirmed order splits to stations; rejection is shown to the customer; both logged with who and when |
| FR-21 | List of Ready items by table; mark Served | Must | Item disappears from list and shows Served to the customer |
| FR-22 | Table calls (waiter / bill); mark handled | Must | Call cleared on every counter screen once one handles it |
| FR-23 | Place an order for a table on a customer's behalf | Must | Order is confirmed at once (staff placed it) and logged with the staff member's name |

### Station
| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-30 | Station screen shows only that station's items, oldest first | Must | Items for other stations never appear |
| FR-31 | Mark items Preparing, then Ready | Must | Status can only move forward in order; change visible to the counter and customer within 5 s |
| FR-32 | Delayed items highlighted (A-10) | Must | Item past its limit is visibly marked |
| FR-33 | Sound on new items | Must | Plays a sound when new items arrive. Browsers need one tap to allow sound, so the screen opens with an "Start" button |

### Counter: bills (was Cashier until D-16)
| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-40 | List of open tables with running bill totals | Must | Totals match the sum of non-cancelled lines − discounts |
| FR-41 | Cancel a confirmed item, or apply a discount (amount or %) to a line or to the bill; a reason is required | Must | No reason → refused; logged with who, when, reason; allowed for counter and admin only |
| FR-42 | Mark bill Paid with method (cash/card); this closes the table session | Must | Only counter or admin; a station attempt is refused by the server; session closes and table becomes free |
| FR-43 | Printable bill | Should | Browser print gives a clean receipt layout |
| FR-44 | Daily cash closing: system shows expected cash for the business day, counter enters counted cash, difference is saved | Must | Closing record stored with who, expected, counted, difference |
| FR-45 | Cannot mark Paid while items are still unserved or unconfirmed without first cancelling them | Should | Warning shown; counter must resolve or confirm |

### Admin
| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-50 | Manage categories and menu items (name, description, price, category, station, photo optional, active) | Must | Price change does not alter existing bill lines |
| FR-51 | Sold-out toggle per item (also available to the counter) | Must | Takes effect for customers within 5 s |
| FR-52 | Manage stations (name, delay limit) | Must | |
| FR-53 | Manage tables; generate, regenerate and print QR codes | Must | Printable sheet of QR codes with table names; regenerate kills the old code |
| FR-54 | Manage staff: create, deactivate, reset password, assign role (and station for station staff) | Must | Deactivated staff are logged out and cannot log in |
| FR-55 | Daily sales report: totals, cash vs card, discounts, cancellations, best-selling items | Must | Figures match the paid bills of that business day |
| FR-56 | Audit log of confirmations, rejections, cancellations, discounts, payments, price changes, staff changes | Must | Read-only; filter by date, user and action |
| FR-57 | Settings: restaurant name, logo, accent colour, business day cut-off, Google review link | Must | Changing name/logo/colour rebrands the customer pages (useful for each sales pitch) |
| FR-58 | View customer feedback | Should | List with rating, comment, table, date |
| FR-59 | Item sizes, each with its own price (e.g. pizza Small/Medium/Large); items without sizes have one price | Must | Customer picks a size; bill line shows the size and its price |

### Staff access (all roles)
| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-60 | Staff log in with username and password; each role sees only its own screens | Must | The server checks the role on every request, not just the menu; a station calling a counter endpoint directly gets "forbidden" |

## Non-functional requirements

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| NFR-1 | Money stored as integer PKR everywhere; no floating point in money maths | Must | Code review plus tests on rounding |
| NFR-2 | Bill lines store the price (and item name) at ordering time | Must | Test: change price after ordering → bill unchanged |
| NFR-3 | Passwords hashed with a modern algorithm (bcrypt/argon2); secure session cookies; HTTPS in production | Must | No plain passwords in database or logs |
| NFR-4 | Table tokens and session keys are random and at least 128 bits | Must | |
| NFR-5 | Rate limits on customer actions (ordering, calls) to stop spam | Should | Excess requests refused politely |
| NFR-6 | Customer pages are mobile-first and work on low-end Android phones with weak internet | Must | Menu loads in under 3 s on a slow 3G profile |
| NFR-7 | Live updates reach staff and customer screens within 5 s, and recover by themselves after a connection drop | Must | |
| NFR-8 | Handles about 15 tables and 10 staff screens at once | Should | Simple load test |
| NFR-9 | Daily automatic database backup with a tested restore | Must | Restore drill documented |
| NFR-10 | Station screen readable from about 2 m (large text, clear colours) | Should | |

### Demo
| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-70 | Realistic demo data: a Pakistani restaurant menu with photos or icons, stations (Grill/BBQ, Karahi & Handi, Pizza, Drinks), 10 tables, one staff account per role | Must | A fresh install shows a full menu and can run the whole flow straight away |
| FR-71 | Demo reset: one command (and an admin button in demo mode) restores the demo data | Should | After reset, everything matches a fresh install |
| FR-72 | Demo login page with one-click login buttons for each role, only when demo mode is on | Should | Buttons absent when demo mode is off |
| FR-73 | Demo guide: a short page or README section with the order in which to show screens to an owner | Should | |

## Answered questions (2026-12-10)

1. Tax / service charge: none.
2. Item sizes: yes, each size has its own price.
3. Scale: small.
4. Confirm the first order from every new phone: yes.

**Approved by user:** yes (2026-12-10, by answering the open questions)
