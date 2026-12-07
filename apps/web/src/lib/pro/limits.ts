/**
 * Pro + API limits (owner, v3 Phase 17 part 2), pure so the edges are unit-tested. Over a limit
 * the API answers 429 with Retry-After; there is never an extra charge.
 */
export const MAX_ACTIVE_KEYS = 3;
export const API_PER_MINUTE = 60; // per account
export const API_PER_MONTH = 50_000; // per account, calendar month in UTC
export const CSV_PER_DAY = 50; // per account, UTC day (Premium and Pro + API)

/** "2027-01-31" (UTC) */
export const utcDay = (now: Date) => now.toISOString().slice(0, 10);

/** The first day of `now`'s month, "2027-01-01" (UTC). */
export const monthStart = (now: Date) => `${now.toISOString().slice(0, 7)}-01`;

/** The first day of the month `months` before `now`'s, "2026-12-01" (UTC). */
export function monthsBack(now: Date, months: number): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months, 1));
  return d.toISOString().slice(0, 10);
}

/** Seconds until the next UTC month starts (Retry-After for the monthly limit). */
export function secondsToNextMonth(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

/** Seconds until the next UTC day starts (Retry-After for the CSV limit). */
export function secondsToNextDay(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}
