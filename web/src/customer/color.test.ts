import { describe, expect, it } from 'vitest';
import { accentTokens, contrast } from './color';

describe('accentTokens', () => {
  it('keeps a dark accent as it is and puts white text on it', () => {
    const t = accentTokens('#b45309');
    expect(t.accent).toBe('#b45309');
    expect(t.onAccent).toBe('#ffffff');
    expect(t.accentInk).toBe('#b45309');
  });

  it('puts dark text on a light accent and darkens it for small text on paper', () => {
    const t = accentTokens('#ffd400');
    expect(t.onAccent).toBe('#141414');
    expect(contrast(t.accentInk, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('accepts short hex and falls back to the default for junk', () => {
    expect(accentTokens('#fff').accent).toBe('#ffffff');
    expect(accentTokens('not a colour').accent).toBe('#b45309');
    expect(accentTokens(null).accent).toBe('#b45309');
  });

  it('measures contrast like WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
    expect(contrast('#777777', '#777777')).toBe(1);
  });
});
