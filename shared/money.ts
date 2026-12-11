// All money maths (NFR-1). Money is a whole number of rupees; no floats, no paisa (A-6).
// Rules are in docs/DESIGN.md "Money rules". Used by the server to decide totals and by
// the web app only to show the same numbers.
import type { DiscountKind } from './enums.js';

/** Largest amount we accept anywhere (100 crore). Keeps every product well inside safe integers. */
export const MAX_MONEY = 1_000_000_000;

export function isMoney(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= MAX_MONEY;
}

function assertMoney(n: number, what: string): void {
  if (!isMoney(n)) throw new RangeError(`${what} must be a whole number of rupees from 0 to ${MAX_MONEY}`);
}

/** numerator / denominator rounded half-up, for non-negative integers. The only rounding in the app. */
export function divRoundHalfUp(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator) || numerator < 0)
    throw new RangeError('numerator must be a whole number ≥ 0');
  if (!Number.isSafeInteger(denominator) || denominator <= 0)
    throw new RangeError('denominator must be a whole number > 0');
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

export function lineTotal(unitPrice: number, qty: number): number {
  assertMoney(unitPrice, 'unit price');
  if (!Number.isSafeInteger(qty) || qty < 1) throw new RangeError('quantity must be a whole number ≥ 1');
  const total = unitPrice * qty;
  assertMoney(total, 'line total');
  return total;
}

export function sum(amounts: readonly number[]): number {
  let total = 0;
  for (const a of amounts) {
    assertMoney(a, 'amount');
    total += a;
  }
  assertMoney(total, 'sum');
  return total;
}

/** Check a discount the staff entered: AMOUNT is rupees > 0, PERCENT is a whole percent 1–100. */
export function isValidDiscount(kind: DiscountKind, value: number): boolean {
  if (!Number.isSafeInteger(value) || value < 1) return false;
  return kind === 'PERCENT' ? value <= 100 : value <= MAX_MONEY;
}

/**
 * Rupees a discount takes off.
 * `base` is what the percentage is of; `remaining` is what is still left to discount (the cap).
 */
export function discountAmount(kind: DiscountKind, value: number, base: number, remaining = base): number {
  if (!isValidDiscount(kind, value)) throw new RangeError(`invalid ${kind} discount: ${value}`);
  assertMoney(base, 'discount base');
  assertMoney(remaining, 'remaining amount');
  const raw = kind === 'AMOUNT' ? value : divRoundHalfUp(base * value, 100);
  return Math.min(raw, remaining);
}

export interface BillLineInput {
  id: number;
  unitPrice: number;
  qty: number;
  cancelled: boolean;
}

export interface BillDiscountInput {
  id: number;
  /** null = whole-bill discount */
  orderItemId: number | null;
  kind: DiscountKind;
  value: number;
}

export interface BillLine {
  id: number;
  lineTotal: number;
  discount: number;
  /** lineTotal − discount; 0 for a cancelled line */
  net: number;
  cancelled: boolean;
}

export interface Bill {
  lines: BillLine[];
  /** Σ non-cancelled line totals */
  subtotal: number;
  lineDiscounts: number;
  billDiscount: number;
  /** lineDiscounts + billDiscount */
  discountTotal: number;
  /** subtotal − discountTotal, never below 0 */
  total: number;
  /** Rupees each discount actually takes off now, by discount id (0 if its line was cancelled). */
  discountAmounts: Map<number, number>;
}

/**
 * The bill for a table session. Recomputed from the current lines every time, so a cancelled
 * line drops its discounts and a percent bill discount follows items added later.
 * Line discounts apply first, in the order given (oldest first), each a percent of the line
 * total and capped at what is left of the line. Bill discounts then apply to the subtotal
 * after line discounts, the same way.
 */
export function computeBill(lines: readonly BillLineInput[], discounts: readonly BillDiscountInput[]): Bill {
  const byLine = new Map<number, BillLineInput>();
  for (const l of lines) byLine.set(l.id, l);

  const discountAmounts = new Map<number, number>();
  const lineDiscount = new Map<number, number>();

  for (const d of discounts) {
    if (d.orderItemId === null) continue;
    const line = byLine.get(d.orderItemId);
    if (!line)
      throw new RangeError(`discount ${d.id} is for line ${d.orderItemId}, which is not on this bill`);
    if (line.cancelled) {
      discountAmounts.set(d.id, 0);
      continue;
    }
    const total = lineTotal(line.unitPrice, line.qty);
    const used = lineDiscount.get(line.id) ?? 0;
    const amount = discountAmount(d.kind, d.value, total, total - used);
    lineDiscount.set(line.id, used + amount);
    discountAmounts.set(d.id, amount);
  }

  const billLines: BillLine[] = lines.map((l) => {
    const lt = lineTotal(l.unitPrice, l.qty);
    if (l.cancelled) return { id: l.id, lineTotal: lt, discount: 0, net: 0, cancelled: true };
    const discount = lineDiscount.get(l.id) ?? 0;
    return { id: l.id, lineTotal: lt, discount, net: lt - discount, cancelled: false };
  });

  const subtotal = sum(billLines.filter((l) => !l.cancelled).map((l) => l.lineTotal));
  const lineDiscounts = sum(billLines.map((l) => l.discount));
  const afterLines = subtotal - lineDiscounts;

  let billDiscount = 0;
  for (const d of discounts) {
    if (d.orderItemId !== null) continue;
    const amount = discountAmount(d.kind, d.value, afterLines, afterLines - billDiscount);
    billDiscount += amount;
    discountAmounts.set(d.id, amount);
  }

  const discountTotal = lineDiscounts + billDiscount;
  return {
    lines: billLines,
    subtotal,
    lineDiscounts,
    billDiscount,
    discountTotal,
    total: Math.max(0, subtotal - discountTotal),
    discountAmounts,
  };
}

/** Display form: 1250 → "Rs 1,250". */
export function formatPKR(amount: number): string {
  if (!Number.isSafeInteger(amount)) throw new RangeError('amount must be a whole number');
  const sign = amount < 0 ? '−' : '';
  const digits = String(Math.abs(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}Rs ${digits}`;
}
