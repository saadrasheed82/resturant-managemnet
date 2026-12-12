// Request bodies, checked by the server with these Zod schemas (and reused by the web forms).
import { z } from 'zod';
import { orderLinesInput } from './orders.js';
import { CALL_TYPES, DISCOUNT_KINDS, PAYMENT_METHODS, ROLES } from './enums.js';
import { isValidCutoff } from './time.js';
import { MAX_MONEY } from './money.js';

const id = z.number().int().positive();
const idemKey = z.string().trim().min(8).max(64);
const reason = z.string().trim().min(2, 'Please give a reason').max(200);
const money = z.number().int().min(0).max(MAX_MONEY);

export const JoinBody = z.object({ tableToken: z.string().trim().min(10).max(64) });
export const PlaceOrderBody = z.object({ idempotencyKey: idemKey, items: orderLinesInput });
export const StaffOrderBody = PlaceOrderBody.extend({ tableId: id });
export const CallBody = z.object({ type: z.enum(CALL_TYPES) });
export const FeedbackBody = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).default(''),
});

export const ReasonBody = z.object({ reason });
export const StationStatusBody = z.object({ status: z.enum(['PREPARING', 'READY']) });
export const DiscountBody = z.object({
  orderItemId: id.nullable().default(null),
  kind: z.enum(DISCOUNT_KINDS),
  value: z.number().int().positive(),
  reason,
});
export const PayBody = z.object({
  method: z.enum(PAYMENT_METHODS),
  confirmUnserved: z.boolean().default(false),
});
export const CashClosingBody = z.object({ countedCash: money, note: z.string().trim().max(300).default('') });
export const SoldOutBody = z.object({ soldOut: z.boolean() });

// Admin
const name = z.string().trim().min(1).max(80);
const optionalUrl = z
  .string()
  .trim()
  .max(500)
  .refine((s) => s === '' || /^https?:\/\/\S+$/i.test(s), 'Must start with http:// or https://')
  .transform((s) => (s === '' ? null : s));

export const CategoryBody = z.object({
  name,
  sortOrder: z.number().int().min(0).max(999).default(0),
  active: z.boolean().default(true),
});
export const StationBody = z.object({
  name,
  delayMinutes: z.number().int().min(1).max(240).default(15),
  active: z.boolean().default(true),
});
export const MenuItemBody = z.object({
  categoryId: id,
  stationId: id,
  name,
  description: z.string().trim().max(300).default(''),
  imageUrl: optionalUrl.default(''),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(0),
  sizes: z
    .array(
      z.object({
        id: id.optional(),
        name: z.string().trim().min(1).max(40),
        price: z.number().int().min(1).max(MAX_MONEY),
      }),
    )
    .min(1, 'Add at least one size and price')
    .max(10),
});
export const TableBody = z.object({
  label: z.string().trim().min(1).max(20),
  active: z.boolean().default(true),
});
const password = z.string().min(8, 'At least 8 characters').max(200);
export const StaffCreateBody = z.object({
  name,
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,30}$/, '3–30 letters, numbers, dot, dash or underscore'),
  password,
  role: z.enum(ROLES),
  stationId: id.nullable().default(null),
});
export const StaffUpdateBody = z.object({
  name,
  role: z.enum(ROLES),
  stationId: id.nullable().default(null),
  active: z.boolean(),
});
export const PasswordBody = z.object({ password });
export const SettingsBody = z.object({
  restaurantName: name,
  logoUrl: optionalUrl,
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #b45309'),
  businessDayCutoff: z.string().refine(isValidCutoff, 'Use HH:MM, for example 04:00'),
  googleReviewUrl: optionalUrl,
});
