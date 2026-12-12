// Keeps the owner's accent colour readable whatever they pick in Settings (FR-57).
// WCAG relative luminance and contrast ratio.

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1]!;
  if (h.length === 3) h = h.replace(/./g, (c) => c + c);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

function luminance([r, g, b]: number[]): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
}

export function contrast(a: string, b: string): number {
  const ra = parseHex(a);
  const rb = parseHex(b);
  if (!ra || !rb) return 1;
  const [hi, lo] = [luminance(ra), luminance(rb)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const INK = '#141414';
const WHITE = '#ffffff';
export const DEFAULT_ACCENT = '#b45309';

/** Colours derived from the accent: text on it, and a version dark enough for small text on white paper. */
export function accentTokens(accent: string | null | undefined) {
  const rgb = parseHex(accent ?? '') ?? parseHex(DEFAULT_ACCENT)!;
  const base = toHex(rgb);
  const onAccent = contrast(base, WHITE) >= contrast(base, INK) ? WHITE : INK;
  // Darken in small steps until small text in this colour passes AA (4.5:1) on white.
  let ink = rgb;
  for (let i = 0; i < 20 && contrast(toHex(ink), WHITE) < 4.5; i++) ink = ink.map((v) => v * 0.88) as typeof rgb;
  return { accent: base, onAccent, accentInk: toHex(ink) };
}
