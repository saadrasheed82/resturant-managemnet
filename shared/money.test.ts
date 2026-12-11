import { describe, expect, it } from 'vitest';
import {
  computeBill,
  discountAmount,
  divRoundHalfUp,
  formatPKR,
  isMoney,
  isValidDiscount,
  lineTotal,
  MAX_MONEY,
  sum,
  type BillDiscountInput,
  type BillLineInput,
} from './money.js';

const line = (id: number, unitPrice: number, qty = 1, cancelled = false): BillLineInput => ({
  id,
  unitPrice,
  qty,
  cancelled,
});
const lineDisc = (
  id: number,
  orderItemId: number,
  kind: 'AMOUNT' | 'PERCENT',
  value: number,
): BillDiscountInput => ({
  id,
  orderItemId,
  kind,
  value,
});
const billDisc = (id: number, kind: 'AMOUNT' | 'PERCENT', value: number): BillDiscountInput => ({
  id,
  orderItemId: null,
  kind,
  value,
});

describe('divRoundHalfUp (NFR-1)', () => {
  it('rounds half up and otherwise to nearest', () => {
    expect(divRoundHalfUp(5, 10)).toBe(1); // 0.5 → 1
    expect(divRoundHalfUp(4, 10)).toBe(0);
    expect(divRoundHalfUp(15, 10)).toBe(2); // 1.5 → 2
    expect(divRoundHalfUp(25, 10)).toBe(3); // 2.5 → 3 (not banker's rounding)
    expect(divRoundHalfUp(1049, 100)).toBe(10);
    expect(divRoundHalfUp(1050, 100)).toBe(11);
    expect(divRoundHalfUp(0, 7)).toBe(0);
  });

  it('refuses fractions, negatives and zero denominator', () => {
    expect(() => divRoundHalfUp(1.5, 2)).toThrow(RangeError);
    expect(() => divRoundHalfUp(-1, 2)).toThrow(RangeError);
    expect(() => divRoundHalfUp(1, 0)).toThrow(RangeError);
  });
});

describe('money basics', () => {
  it('isMoney accepts only whole non-negative rupees in range', () => {
    expect(isMoney(0)).toBe(true);
    expect(isMoney(650)).toBe(true);
    expect(isMoney(MAX_MONEY)).toBe(true);
    expect(isMoney(MAX_MONEY + 1)).toBe(false);
    expect(isMoney(1.5)).toBe(false);
    expect(isMoney(-1)).toBe(false);
    expect(isMoney('650')).toBe(false);
    expect(isMoney(NaN)).toBe(false);
  });

  it('lineTotal multiplies whole numbers and rejects bad input', () => {
    expect(lineTotal(650, 3)).toBe(1950);
    expect(() => lineTotal(650, 0)).toThrow(RangeError);
    expect(() => lineTotal(650, 1.5)).toThrow(RangeError);
    expect(() => lineTotal(65.5, 2)).toThrow(RangeError);
    expect(() => lineTotal(MAX_MONEY, 2)).toThrow(RangeError);
  });

  it('sum adds amounts and rejects non-money', () => {
    expect(sum([])).toBe(0);
    expect(sum([100, 250, 1])).toBe(351);
    expect(() => sum([100, 0.5])).toThrow(RangeError);
  });

  it('formatPKR groups thousands', () => {
    expect(formatPKR(0)).toBe('Rs 0');
    expect(formatPKR(650)).toBe('Rs 650');
    expect(formatPKR(1250)).toBe('Rs 1,250');
    expect(formatPKR(1234567)).toBe('Rs 1,234,567');
    expect(formatPKR(-300)).toBe('−Rs 300');
  });
});

describe('discountAmount', () => {
  it('validates discounts', () => {
    expect(isValidDiscount('PERCENT', 100)).toBe(true);
    expect(isValidDiscount('PERCENT', 101)).toBe(false);
    expect(isValidDiscount('PERCENT', 0)).toBe(false);
    expect(isValidDiscount('AMOUNT', 0)).toBe(false);
    expect(isValidDiscount('AMOUNT', 12.5)).toBe(false);
    expect(() => discountAmount('PERCENT', 150, 1000)).toThrow(RangeError);
  });

  it('percent is rounded half-up to the rupee', () => {
    expect(discountAmount('PERCENT', 10, 1000)).toBe(100);
    expect(discountAmount('PERCENT', 15, 650)).toBe(98); // 97.5 → 98
    expect(discountAmount('PERCENT', 7, 649)).toBe(45); // 45.43 → 45
  });

  it('is capped at what is left', () => {
    expect(discountAmount('AMOUNT', 800, 650)).toBe(650);
    expect(discountAmount('PERCENT', 50, 1000, 300)).toBe(300);
  });
});

describe('computeBill', () => {
  it('sums lines with no discounts', () => {
    const b = computeBill([line(1, 650, 2), line(2, 1350)], []);
    expect(b.subtotal).toBe(2650);
    expect(b.discountTotal).toBe(0);
    expect(b.total).toBe(2650);
  });

  it('leaves cancelled lines out and drops their discounts', () => {
    const b = computeBill([line(1, 650), line(2, 1350, 1, true)], [lineDisc(9, 2, 'AMOUNT', 100)]);
    expect(b.subtotal).toBe(650);
    expect(b.total).toBe(650);
    expect(b.discountAmounts.get(9)).toBe(0);
    expect(b.lines[1]).toMatchObject({ cancelled: true, net: 0, discount: 0 });
  });

  it('applies line discounts, then bill discount on what is left', () => {
    // lines 1000 + 500; 10% off line 1 → 100; bill 10% of 1400 → 140
    const b = computeBill(
      [line(1, 500, 2), line(2, 500)],
      [lineDisc(1, 1, 'PERCENT', 10), billDisc(2, 'PERCENT', 10)],
    );
    expect(b.lineDiscounts).toBe(100);
    expect(b.billDiscount).toBe(140);
    expect(b.total).toBe(1260);
    expect(b.lines[0]).toMatchObject({ lineTotal: 1000, discount: 100, net: 900 });
  });

  it('caps stacked line discounts at the line total', () => {
    const b = computeBill(
      [line(1, 650), line(2, 200)],
      [lineDisc(1, 1, 'AMOUNT', 500), lineDisc(2, 1, 'PERCENT', 50)],
    );
    expect(b.discountAmounts.get(1)).toBe(500);
    expect(b.discountAmounts.get(2)).toBe(150); // 50% would be 325, only 150 left
    expect(b.lines[0]!.net).toBe(0);
    expect(b.total).toBe(200);
  });

  it('never goes below zero', () => {
    const b = computeBill([line(1, 650)], [billDisc(1, 'AMOUNT', 5000), billDisc(2, 'PERCENT', 100)]);
    expect(b.billDiscount).toBe(650);
    expect(b.discountAmounts.get(2)).toBe(0);
    expect(b.total).toBe(0);
  });

  it('percent bill discount follows items added later', () => {
    const before = computeBill([line(1, 1000)], [billDisc(1, 'PERCENT', 10)]);
    const after = computeBill([line(1, 1000), line(2, 500)], [billDisc(1, 'PERCENT', 10)]);
    expect(before.total).toBe(900);
    expect(after.total).toBe(1350);
  });

  it('total always equals subtotal minus discounts, in whole rupees', () => {
    const lines = [line(1, 333, 3), line(2, 777), line(3, 125, 7), line(4, 990, 1, true)];
    const discounts = [
      lineDisc(1, 1, 'PERCENT', 13),
      lineDisc(2, 3, 'AMOUNT', 99),
      billDisc(3, 'PERCENT', 7),
    ];
    const b = computeBill(lines, discounts);
    expect(Number.isInteger(b.total)).toBe(true);
    expect(b.total).toBe(b.subtotal - b.discountTotal);
    expect(b.subtotal).toBe(999 + 777 + 875);
    expect(b.discountTotal).toBe([...b.discountAmounts.values()].reduce((a, c) => a + c, 0));
  });

  it('refuses a discount for a line not on the bill', () => {
    expect(() => computeBill([line(1, 650)], [lineDisc(1, 99, 'AMOUNT', 10)])).toThrow(RangeError);
  });
});
