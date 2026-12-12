// Restaurant time. Times are stored as UTC; the restaurant runs on Asia/Karachi time (UTC+5, no DST).
// A "business day" ends at the cut-off set by the admin (A-9), so 01:30 on Saturday still counts as Friday.

export const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000;

const CUTOFF_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidCutoff(cutoff: string): boolean {
  return CUTOFF_RE.test(cutoff);
}

function cutoffMs(cutoff: string): number {
  const m = CUTOFF_RE.exec(cutoff);
  if (!m) throw new RangeError(`cut-off must be HH:MM, got ${cutoff}`);
  return (Number(m[1]) * 60 + Number(m[2])) * 60_000;
}

/** The business date (YYYY-MM-DD) that the moment `at` belongs to. */
export function businessDate(at: Date | number, cutoff = '04:00'): string {
  const ms = typeof at === 'number' ? at : at.getTime();
  return new Date(ms + KARACHI_OFFSET_MS - cutoffMs(cutoff)).toISOString().slice(0, 10);
}

export function isIsoDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

/** Karachi clock time "HH:MM" for display. */
export function karachiTime(at: Date | number): string {
  const ms = typeof at === 'number' ? at : at.getTime();
  return new Date(ms + KARACHI_OFFSET_MS).toISOString().slice(11, 16);
}

/** Karachi date and time "YYYY-MM-DD HH:MM" for display. */
export function karachiDateTime(at: Date | number): string {
  const ms = typeof at === 'number' ? at : at.getTime();
  return new Date(ms + KARACHI_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
}
