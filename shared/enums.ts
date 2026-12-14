/** COUNTER does both front-of-house jobs: confirms orders, serves, takes payment (D-16). */
export const ROLES = ['COUNTER', 'STATION', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

/** Item lifecycle; see the state diagram in docs/DESIGN.md. */
export const ITEM_STATUSES = ['AWAITING', 'NEW', 'PREPARING', 'READY', 'SERVED', 'CANCELLED'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const SESSION_STATUSES = ['OPEN', 'CLOSED'] as const;
export const CALL_TYPES = ['WAITER', 'BILL'] as const;
export type CallType = (typeof CALL_TYPES)[number];
export const CALL_STATUSES = ['OPEN', 'DONE'] as const;
export const DISCOUNT_KINDS = ['AMOUNT', 'PERCENT'] as const;
export type DiscountKind = (typeof DISCOUNT_KINDS)[number];
export const PAYMENT_METHODS = ['CASH', 'CARD'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
