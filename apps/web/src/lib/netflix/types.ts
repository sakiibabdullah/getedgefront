/**
 * Other services · Netflix Top 10 (owner 2026-12-13): the shapes of the netflix-web app's API and
 * strict validators for them. A response that doesn't match is rejected (never shown half-read).
 * Titles and numbers only: nothing here carries an image or a URL from Netflix.
 */

export type NfStatus = "ok" | "partial" | "failed";
export type NfType = "tv" | "movie";

export interface NfRow {
  rank: number;
  title_id: number;
  title: string;
  type: NfType;
  season: number | string | null;
  rank_yesterday: number | null;
  is_new: boolean;
  days_in_top10: number;
  days_at_1: number;
}

export interface NfDay {
  date: string;
  captured_at: string | null;
  status: NfStatus;
  tv: NfRow[];
  movie: NfRow[];
}

export interface NfDays {
  days: { date: string; status: NfStatus }[];
  latest: string | null;
}

export interface NfTitle {
  title_id: number;
  title: string;
  type: NfType;
  season: number | string | null;
  days_in_top10: number;
  days_at_1: number;
  best_rank: number | null;
  history: { date: string; rank: number }[];
}

export interface NfHealth {
  last_successful_run: string | null;
  last_successful_run_at: string | null;
}

export class NfShapeError extends Error {}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS = new Set(["ok", "partial", "failed"]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const bad = (what: string): never => {
  throw new NfShapeError(`unexpected Netflix API response: ${what}`);
};
const int = (v: unknown, what: string, min = 0): number =>
  typeof v === "number" && Number.isInteger(v) && v >= min ? v : bad(what);
const intOrNull = (v: unknown, what: string, min = 0): number | null =>
  v === null || v === undefined ? null : int(v, what, min);
const str = (v: unknown, what: string): string =>
  typeof v === "string" && v.length > 0 && v.length <= 300 ? v : bad(what);
const date = (v: unknown, what: string): string =>
  typeof v === "string" && DATE_RE.test(v) ? v : bad(what);
const kind = (v: unknown): NfType => (v === "tv" || v === "movie" ? v : bad("type"));
const season = (v: unknown): number | string | null =>
  v === null || v === undefined
    ? null
    : typeof v === "number" && Number.isInteger(v) && v > 0
      ? v
      : typeof v === "string" && v.length <= 60
        ? v
        : bad("season");

export function parseRow(v: unknown): NfRow {
  if (!isObj(v)) return bad("row");
  return {
    rank: int(v.rank, "rank", 1),
    title_id: int(v.title_id, "title_id", 1),
    title: str(v.title, "title"),
    type: kind(v.type),
    season: season(v.season),
    rank_yesterday: intOrNull(v.rank_yesterday, "rank_yesterday", 1),
    is_new: typeof v.is_new === "boolean" ? v.is_new : bad("is_new"),
    days_in_top10: int(v.days_in_top10, "days_in_top10", 1),
    days_at_1: int(v.days_at_1, "days_at_1"),
  };
}

export function parseDay(v: unknown): NfDay {
  if (!isObj(v)) return bad("day");
  const rows = (x: unknown, what: string) => (Array.isArray(x) ? x.map(parseRow) : bad(what));
  return {
    date: date(v.date, "date"),
    captured_at: v.captured_at === null || v.captured_at === undefined ? null : str(v.captured_at, "captured_at"),
    status: STATUS.has(v.status as string) ? (v.status as NfStatus) : bad("status"),
    tv: rows(v.tv ?? [], "tv").sort((a, b) => a.rank - b.rank),
    movie: rows(v.movie ?? [], "movie").sort((a, b) => a.rank - b.rank),
  };
} // prettier-ignore

export function parseDays(v: unknown): NfDays {
  if (!isObj(v) || !Array.isArray(v.days)) return bad("days");
  return {
    days: v.days
      .map((d) => {
        if (!isObj(d)) return bad("days[]");
        return { date: date(d.date, "days[].date"), status: STATUS.has(d.status as string) ? (d.status as NfStatus) : bad("days[].status") };
      })
      .sort((a, b) => a.date.localeCompare(b.date)),
    latest: v.latest === null || v.latest === undefined ? null : date(v.latest, "latest"),
  };
} // prettier-ignore

export function parseTitle(v: unknown): NfTitle {
  if (!isObj(v) || !Array.isArray(v.history)) return bad("title");
  return {
    title_id: int(v.title_id ?? v.id, "title_id", 1),
    title: str(v.title, "title"),
    type: kind(v.type),
    season: season(v.season),
    days_in_top10: int(v.days_in_top10, "days_in_top10"),
    days_at_1: int(v.days_at_1, "days_at_1"),
    best_rank: intOrNull(v.best_rank, "best_rank", 1),
    history: v.history
      .map((h) => {
        if (!isObj(h)) return bad("history[]");
        return { date: date(h.date, "history[].date"), rank: int(h.rank, "history[].rank", 1) };
      })
      .sort((a, b) => a.date.localeCompare(b.date)),
  };
} // prettier-ignore

export function parseHealth(v: unknown): NfHealth {
  if (!isObj(v)) return bad("healthz");
  const opt = (x: unknown, what: string) => (x === null || x === undefined ? null : str(x, what));
  return {
    last_successful_run: opt(v.last_successful_run, "last_successful_run"),
    last_successful_run_at: opt(v.last_successful_run_at, "last_successful_run_at"),
  };
}

/** "Season 2" for a number, the text as sent otherwise, null without a season. */
export function seasonLabel(s: number | string | null): string | null {
  if (s === null) return null;
  return typeof s === "number" ? `Season ${s}` : s;
}
