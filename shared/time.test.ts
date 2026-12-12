import { describe, it, expect } from 'vitest';
import { businessDate, isIsoDate, isValidCutoff, karachiTime } from './time.js';

describe('business date (A-9)', () => {
  it('uses Karachi time', () => {
    // 2026-12-11 20:00 UTC = 2026-12-12 01:00 Karachi, before the 04:00 cut-off → still the 11th
    expect(businessDate(Date.UTC(2026, 11, 11, 20, 0))).toBe('2026-12-11');
    // 2026-12-11 23:00 UTC = 04:00 Karachi on the 12th → the 12th starts
    expect(businessDate(Date.UTC(2026, 11, 11, 23, 0))).toBe('2026-12-12');
    expect(businessDate(Date.UTC(2026, 11, 11, 22, 59))).toBe('2026-12-11');
  });

  it('honours a custom cut-off', () => {
    // 2026-12-11 19:30 UTC = 00:30 Karachi on the 12th
    expect(businessDate(Date.UTC(2026, 11, 11, 19, 30), '00:00')).toBe('2026-12-12');
    expect(businessDate(Date.UTC(2026, 11, 11, 19, 30), '02:00')).toBe('2026-12-11');
  });

  it('validates inputs', () => {
    expect(isValidCutoff('04:00')).toBe(true);
    expect(isValidCutoff('24:00')).toBe(false);
    expect(isValidCutoff('4:00')).toBe(false);
    expect(isIsoDate('2026-12-11')).toBe(true);
    expect(isIsoDate('2026-13-45')).toBe(false);
    expect(() => businessDate(0, 'bad')).toThrow(RangeError);
  });

  it('shows Karachi clock time', () => {
    expect(karachiTime(Date.UTC(2026, 11, 11, 7, 5))).toBe('12:05');
  });
});
