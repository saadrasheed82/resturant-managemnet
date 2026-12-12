// Database schema (PostgreSQL, hosted on Supabase). Money columns are integer PKR (no paisa).
// Times are timestamptz. Row Level Security is on for every table with no policies: Supabase's
// public REST API cannot read or write anything, only the server's direct connection can (D-14).
import { sql } from 'drizzle-orm';
import { pgTable, integer, text, boolean, timestamp, jsonb, uniqueIndex, index } from 'drizzle-orm/pg-core';
import {
  ROLES,
  ITEM_STATUSES,
  ORDER_STATUSES,
  SESSION_STATUSES,
  CALL_TYPES,
  CALL_STATUSES,
  DISCOUNT_KINDS,
  PAYMENT_METHODS,
} from '../../shared/enums.js';

const id = () => integer('id').primaryKey().generatedByDefaultAsIdentity();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => ts('created_at').notNull().defaultNow();
const flag = (name: string, value: boolean) => boolean(name).notNull().default(value);

export const settings = pgTable('settings', {
  id: integer('id').primaryKey(), // always 1
  restaurantName: text('restaurant_name').notNull(),
  logoUrl: text('logo_url'),
  accentColor: text('accent_color').notNull().default('#b45309'),
  businessDayCutoff: text('business_day_cutoff').notNull().default('04:00'), // HH:MM, Asia/Karachi
  googleReviewUrl: text('google_review_url'),
}).enableRLS();

export const stations = pgTable('stations', {
  id: id(),
  name: text('name').notNull().unique(),
  delayMinutes: integer('delay_minutes').notNull().default(15),
  active: flag('active', true),
}).enableRLS();

export const staff = pgTable('staff', {
  id: id(),
  name: text('name').notNull(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ROLES }).notNull(),
  stationId: integer('station_id').references(() => stations.id),
  active: flag('active', true),
  createdAt: createdAt(),
}).enableRLS();

export const staffSessions = pgTable('staff_sessions', {
  id: text('id').primaryKey(), // SHA-256 of the cookie token; the token itself is never stored
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  expiresAt: ts('expires_at').notNull(),
}).enableRLS();

export const categories = pgTable('categories', {
  id: id(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: flag('active', true),
}).enableRLS();

export const menuItems = pgTable('menu_items', {
  id: id(),
  categoryId: integer('category_id')
    .notNull()
    .references(() => categories.id),
  stationId: integer('station_id')
    .notNull()
    .references(() => stations.id),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  imageUrl: text('image_url'),
  soldOut: flag('sold_out', false),
  active: flag('active', true),
  sortOrder: integer('sort_order').notNull().default(0),
}).enableRLS();

export const itemSizes = pgTable('item_sizes', {
  id: id(),
  menuItemId: integer('menu_item_id')
    .notNull()
    .references(() => menuItems.id),
  name: text('name').notNull(), // "Regular" when the item has only one size
  price: integer('price').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: flag('active', true),
}).enableRLS();

export const diningTables = pgTable('dining_tables', {
  id: id(),
  label: text('label').notNull().unique(),
  qrToken: text('qr_token').notNull().unique(),
  active: flag('active', true),
}).enableRLS();

export const tableSessions = pgTable(
  'table_sessions',
  {
    id: id(),
    tableId: integer('table_id')
      .notNull()
      .references(() => diningTables.id),
    status: text('status', { enum: SESSION_STATUSES }).notNull().default('OPEN'),
    openedAt: ts('opened_at').notNull().defaultNow(),
    closedAt: ts('closed_at'),
  },
  (t) => [
    // A table can have at most one open visit; the database enforces it even under races.
    uniqueIndex('one_open_session_per_table')
      .on(t.tableId)
      .where(sql`status = 'OPEN'`),
  ],
).enableRLS();

export const devices = pgTable('devices', {
  id: id(),
  tableId: integer('table_id')
    .notNull()
    .references(() => diningTables.id),
  sessionId: integer('session_id').references(() => tableSessions.id), // null until it joins a visit
  keyHash: text('key_hash').notNull().unique(),
  trusted: flag('trusted', false),
  createdAt: createdAt(),
  expiresAt: ts('expires_at').notNull(),
}).enableRLS();

export const orders = pgTable(
  'orders',
  {
    id: id(),
    sessionId: integer('session_id')
      .notNull()
      .references(() => tableSessions.id),
    deviceId: integer('device_id').references(() => devices.id),
    placedByStaffId: integer('placed_by_staff_id').references(() => staff.id),
    status: text('status', { enum: ORDER_STATUSES }).notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    confirmedById: integer('confirmed_by_id').references(() => staff.id),
    confirmedAt: ts('confirmed_at'),
    rejectReason: text('reject_reason'),
    createdAt: createdAt(),
  },
  (t) => [
    // Duplicate-order protection: one order per idempotency key per sender.
    uniqueIndex('orders_device_idem').on(t.deviceId, t.idempotencyKey),
    uniqueIndex('orders_staff_idem').on(t.placedByStaffId, t.idempotencyKey),
    index('orders_session').on(t.sessionId),
  ],
).enableRLS();

export const orderItems = pgTable(
  'order_items',
  {
    id: id(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id),
    menuItemId: integer('menu_item_id')
      .notNull()
      .references(() => menuItems.id),
    sizeId: integer('size_id')
      .notNull()
      .references(() => itemSizes.id),
    // Snapshots: the bill keeps what was ordered even if the menu changes later.
    nameSnapshot: text('name_snapshot').notNull(),
    sizeSnapshot: text('size_snapshot').notNull(),
    unitPrice: integer('unit_price').notNull(),
    stationId: integer('station_id')
      .notNull()
      .references(() => stations.id),
    qty: integer('qty').notNull(),
    note: text('note').notNull().default(''),
    status: text('status', { enum: ITEM_STATUSES }).notNull(),
    sentAt: ts('sent_at'), // when it reached the station
    preparingAt: ts('preparing_at'),
    readyAt: ts('ready_at'),
    servedAt: ts('served_at'),
    cancelledAt: ts('cancelled_at'),
    cancelReason: text('cancel_reason'),
    cancelledById: integer('cancelled_by_id').references(() => staff.id),
  },
  (t) => [
    index('order_items_order').on(t.orderId),
    index('order_items_station_status').on(t.stationId, t.status),
  ],
).enableRLS();

export const discounts = pgTable('discounts', {
  id: id(),
  sessionId: integer('session_id')
    .notNull()
    .references(() => tableSessions.id),
  orderItemId: integer('order_item_id').references(() => orderItems.id), // null = whole bill
  kind: text('kind', { enum: DISCOUNT_KINDS }).notNull(),
  value: integer('value').notNull(), // rupees for AMOUNT, whole percent for PERCENT
  amount: integer('amount').notNull(), // rupees actually taken off, computed by shared/money.ts
  reason: text('reason').notNull(),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  createdAt: createdAt(),
}).enableRLS();

export const payments = pgTable('payments', {
  id: id(),
  sessionId: integer('session_id')
    .notNull()
    .unique()
    .references(() => tableSessions.id),
  billNo: integer('bill_no').notNull().unique(), // printed on the bill; sequential
  total: integer('total').notNull(),
  method: text('method', { enum: PAYMENT_METHODS }).notNull(),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  businessDate: text('business_date').notNull(), // YYYY-MM-DD
  paidAt: ts('paid_at').notNull().defaultNow(),
}).enableRLS();

export const tableCalls = pgTable(
  'table_calls',
  {
    id: id(),
    sessionId: integer('session_id').references(() => tableSessions.id),
    tableId: integer('table_id')
      .notNull()
      .references(() => diningTables.id),
    type: text('type', { enum: CALL_TYPES }).notNull(),
    status: text('status', { enum: CALL_STATUSES }).notNull().default('OPEN'),
    handledById: integer('handled_by_id').references(() => staff.id),
    createdAt: createdAt(),
    handledAt: ts('handled_at'),
  },
  (t) => [
    uniqueIndex('one_open_call_per_type')
      .on(t.tableId, t.type)
      .where(sql`status = 'OPEN'`),
  ],
).enableRLS();

export const feedback = pgTable('feedback', {
  id: id(),
  sessionId: integer('session_id')
    .notNull()
    .unique()
    .references(() => tableSessions.id),
  rating: integer('rating').notNull(),
  comment: text('comment').notNull().default(''),
  createdAt: createdAt(),
}).enableRLS();

export const cashClosings = pgTable('cash_closings', {
  id: id(),
  businessDate: text('business_date').notNull().unique(),
  expectedCash: integer('expected_cash').notNull(),
  countedCash: integer('counted_cash').notNull(),
  difference: integer('difference').notNull(),
  note: text('note').notNull().default(''),
  staffId: integer('staff_id')
    .notNull()
    .references(() => staff.id),
  createdAt: createdAt(),
}).enableRLS();

export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    at: ts('at').notNull().defaultNow(),
    staffId: integer('staff_id').references(() => staff.id),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: integer('entity_id'),
    details: jsonb('details').$type<Record<string, unknown>>(),
  },
  (t) => [index('audit_at').on(t.at)],
).enableRLS();

/**
 * Daily snapshots of every other table (NFR-9, D-15). Not part of ALL_TABLES: a demo reset or a
 * restore leaves the backups in place.
 */
export const backups = pgTable('backups', {
  id: id(),
  createdAt: createdAt(),
  data: jsonb('data').notNull(),
}).enableRLS();

/** Every table, children before parents (reverse it to insert parents first). */
export const ALL_TABLES = [
  auditLog,
  cashClosings,
  feedback,
  tableCalls,
  payments,
  discounts,
  orderItems,
  orders,
  devices,
  tableSessions,
  diningTables,
  itemSizes,
  menuItems,
  categories,
  staffSessions,
  staff,
  stations,
  settings,
] as const;
