/**
 * Netflix Top 10: dates in US Eastern time, the next official weekly chart, "this week so far" and
 * the move display. Pure, so every rule is unit-tested. Only captured days count; a failed day is
 * "Not captured", never guessed.
 */
import type { NfDay, NfRow, NfStatus, NfType } from "./types";

const ET = "America/New_York";
const DAY = 86_400_000;

/** The calendar date in ET (YYYY-MM-DD) at an instant. */
export function etDate(ms: number): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: ET, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
} // prettier-ignore

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export function weekday(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** The Monday of the Monday–Sunday week holding `iso`. */
export function mondayOf(iso: string): string {
  return addDays(iso, -((weekday(iso) + 6) % 7));
}

export interface OfficialChart {
  tuesday: string; // the next official chart day, ET
  daysLeft: number;
  weekStart: string; // the Monday–Sunday it covers
  weekEnd: string;
}

/** The next Tuesday in ET; from Tuesday 00:00 ET onward, the Tuesday after. It covers the
 * Monday–Sunday that ends the Sunday before it. (No publish time: we don't know it.) */
export function nextOfficialChart(nowMs: number): OfficialChart {
  const today = etDate(nowMs);
  const wd = weekday(today);
  const daysLeft = wd === 2 ? 7 : (2 - wd + 7) % 7;
  const tuesday = addDays(today, daysLeft);
  return { tuesday, daysLeft, weekStart: addDays(tuesday, -8), weekEnd: addDays(tuesday, -2) };
}

/**
 * The week of "This week so far" for a selected day: the official chart's week (tile 4) when the
 * day is in it or after it (on Monday that is last week, still to be published); for an earlier
 * day, the Monday–Sunday holding it. Always up to the selected day, at most the week's Sunday.
 */
export function weekFor(selected: string, nowMs: number): { start: string; end: string; through: string } {
  const c = nextOfficialChart(nowMs);
  const start = selected >= c.weekStart ? c.weekStart : mondayOf(selected);
  const end = addDays(start, 6);
  return { start, end, through: selected < end ? selected : end };
} // prettier-ignore

export interface WeekRow {
  title_id: number;
  title: string;
  season: number | string | null;
  type: NfType;
  days_at_1: number;
  days_in: number;
  avg_rank: number;
}

export interface WeekList {
  captured: number; // M: days this week with this list captured
  rows: WeekRow[]; // top 3: days at #1, then average rank
}

/** Top 3 titles of one list over the week's captured days (a failed day, or a partial day without
 * this list, doesn't count: M only counts days the list was captured). */
export function weekList(days: NfDay[], type: NfType): WeekList {
  const captured = days.filter((d) => d.status !== "failed" && d[type].length > 0);
  const by = new Map<number, { row: NfRow; ranks: number[] }>();
  for (const d of captured) {
    for (const r of d[type]) {
      const e = by.get(r.title_id) ?? { row: r, ranks: [] };
      e.ranks.push(r.rank);
      by.set(r.title_id, e);
    }
  }
  const rows = [...by.values()].map(({ row, ranks }) => ({
    title_id: row.title_id, title: row.title, season: row.season, type,
    days_at_1: ranks.filter((x) => x === 1).length, days_in: ranks.length,
    avg_rank: Math.round((ranks.reduce((a, b) => a + b, 0) / ranks.length) * 10) / 10,
  })); // prettier-ignore
  rows.sort(
    (a, b) => b.days_at_1 - a.days_at_1 || a.avg_rank - b.avg_rank || a.title_id - b.title_id,
  );
  return { captured: captured.length, rows: rows.slice(0, 3) };
}

export type Move = { kind: "new" } | { kind: "same" } | { kind: "up"; n: number } | { kind: "down"; n: number } | { kind: "none" }; // prettier-ignore

/** NEW / = / ▲n / ▼n vs the previous saved day; "none" when there is nothing to compare. */
export function moveOf(r: Pick<NfRow, "rank" | "rank_yesterday" | "is_new">): Move {
  if (r.is_new) return { kind: "new" };
  if (r.rank_yesterday === null) return { kind: "none" };
  if (r.rank_yesterday === r.rank) return { kind: "same" };
  return r.rank < r.rank_yesterday ? { kind: "up", n: r.rank_yesterday - r.rank } : { kind: "down", n: r.rank - r.rank_yesterday };
} // prettier-ignore

export function moveText(m: Move): string {
  switch (m.kind) {
    case "new": return "NEW";
    case "same": return "=";
    case "up": return `▲${m.n}`;
    case "down": return `▼${m.n}`;
    default: return "—";
  }
} // prettier-ignore

/** "1st", "2nd", "3rd", "4th", "11th", "22nd". */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** The saved day before `date` (any status), or null. */
export function previousSaved(
  days: { date: string; status: NfStatus }[],
  date: string,
): string | null {
  const before = days.filter((d) => d.date < date);
  return before.length ? before[before.length - 1]!.date : null;
}

/** The last `n` saved days up to `date` (oldest first). */
export function lastSaved(days: { date: string; status: NfStatus }[], date: string, n = 7) {
  return days.filter((d) => d.date <= date).slice(-n);
}
