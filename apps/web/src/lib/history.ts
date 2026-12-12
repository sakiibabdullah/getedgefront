/**
 * v4 Part C, the History tab (design design/v4/History.dc.html): the pure parts. A climate day is
 * local standard time midnight to midnight (1-1 AM clock time during DST), the NWS CLI day.
 * Nothing here fills in a value: a part we don't have says why.
 */
import type { HistoryPoint, HistoryResponse } from "@/lib/premium/types";
import { fmtFExact } from "@/lib/temp";
import { formatLocalTime, hhmmTo12h, tzAbbrev } from "@/lib/time";
import type { DailySummaryRow } from "@/lib/types";

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

/** The climate date (YYYY-MM-DD) holding `now`, for a station `stdOffsetMin` from UTC. */
export function climateToday(now: number, stdOffsetMin: number): string {
  return new Date(now + stdOffsetMin * 60_000).toISOString().slice(0, 10);
}

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** A real calendar date, not after today; else null (the page then shows yesterday). */
export function validDay(s: string | null | undefined, today: string): string | null {
  if (!s || !DATE_RE.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return null;
  return s <= today ? s : null;
}

/** The picker's quick days: the 8 climate days ending today. */
export function recentDays(today: string): string[] {
  return Array.from({ length: 8 }, (_, i) => addDays(today, i - 7));
}

/** "Dec 8". */
export function chipLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
} // prettier-ignore

/** "Monday, December 8, 2026". */
export function dayTitle(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
} // prettier-ignore

/** "midnight to midnight EST" or, in DST, "1 AM to 1 AM CDT (midnight to midnight CST)". */
export function windowText(dayStart: string, tz: string): string {
  const clock = formatLocalTime(dayStart, tz);
  const zone = tzAbbrev(dayStart, tz);
  if (clock === "12:00 AM") return `midnight to midnight ${zone}`;
  const std = zone.replace("DT", "ST");
  return `${clock.replace(":00", "")} to ${clock.replace(":00", "")} ${zone} (midnight to midnight ${std})`;
}

/** CLI times are local standard time ("14:41" → "2:41 PM", plus "LST" on DST days). */
export function cliTime(hhmm: string | null, dst: boolean): string {
  if (!hhmm) return "—";
  return `${hhmmTo12h(hhmm)}${dst ? " LST" : ""}`;
}

export function isDstDay(h: Pick<HistoryResponse, "day_start" | "tz">): boolean {
  return formatLocalTime(h.day_start, h.tz) !== "12:00 AM";
}

export function cliKind(cli: DailySummaryRow): string {
  if (cli.status !== "ok") return cli.status === "not_available" ? "no CLI for this station" : "no CLI received";
  return cli.covers.kind === "final" ? "final" : "intraday (not final)";
} // prettier-ignore

/** "the CLI high beat the highest hourly METAR by 1°" (design wording), or null. */
export function comparison(h: Pick<HistoryResponse, "cli" | "highest_metar">): string | null {
  const cli = h.cli.max_f;
  const m = h.highest_metar?.temp?.f_rounded;
  if (cli == null || m == null) return null;
  if (cli === m) return "the CLI high matched the highest hourly METAR";
  return cli > m ? `the CLI high beat the highest hourly METAR by ${cli - m}°` : `the highest hourly METAR was ${m - cli}° above the CLI high`;
} // prettier-ignore

/** Forecast minus the CLI high: "+1°", "0°", "−2°"; "—" without a CLI high. */
export function vsCli(value: number, cliMax: number | null): string {
  if (cliMax == null) return "—";
  const d = value - cliMax;
  return d === 0 ? "0°" : `${d > 0 ? "+" : "−"}${Math.abs(d)}°`;
}

export function nbmText(n: NonNullable<HistoryResponse["nbm"]>): string {
  if (n.lo == null) return `${n.hi}° or below (${n.percent}%)`;
  if (n.hi == null) return `${n.lo}° or above (${n.percent}%)`;
  return `${n.lo === n.hi ? `${n.lo}°` : `${n.lo}–${n.hi}°`} (${n.percent}%)`;
}

export function nbmVsCli(n: NonNullable<HistoryResponse["nbm"]>, cliMax: number | null): string {
  if (cliMax == null) return "—";
  if (n.lo != null && cliMax < n.lo) return `CLI ${n.lo - cliMax}° below`;
  if (n.hi != null && cliMax > n.hi) return `CLI ${cliMax - n.hi}° above`;
  return "in range ✓";
}

/** Why the 5-minute parts are empty. */
export function fiveMinuteNote(h: Pick<HistoryResponse, "five_minute" | "retention">): string | null {
  switch (h.five_minute) {
    case "ok": return null;
    case "not_kept": return `5-minute readings are kept ${h.retention.five_minute_days} days; this day is older.`;
    case "not_in_feed": return "This station isn't in the 5-minute feed.";
    default: return "No 5-minute readings were received for this day.";
  }
} // prettier-ignore

export function retentionNote(r: HistoryResponse["retention"]): string {
  const since = r.collecting_since ? ` (since ${chipLabel(r.collecting_since)}, ${r.collecting_since.slice(0, 4)})` : "";
  return `History kept: METAR and CLI/DSM since we started collecting${since}; 5-minute readings for ${r.five_minute_days} days; the forecast archive for ${r.forecast_days} days. Days outside that show what we still have, with a note.`;
} // prettier-ignore

/** NWS rounding of °C → whole °F in integer tenths (B9), "" when there is no value. */
export function cToFWhole(c: number | null): number | null {
  if (c == null) return null;
  const c10 = Math.round(c * 10);
  return Math.floor((c10 * 18 + 3200 + 50) / 100);
}

export interface DayRow {
  time_utc: string;
  time_local: string;
  source: string;
  temp_c: number | null;
  temp_f: number | null;
  temp_f_exact: string;
  dewpoint_f: number | null;
  wind_dir: number | null;
  wind_kt: number | null;
  gust_kt: number | null;
  raw: string;
}

function local(iso: string, tz: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${tzAbbrev(iso, tz)}`;
} // prettier-ignore

/** Every METAR/SPECI and 5-minute reading of the day, oldest first (table and CSV). */
export function dayRows(h: HistoryResponse): DayRow[] {
  const rows: DayRow[] = [];
  for (const m of h.metars) {
    rows.push({
      time_utc: m.observed_at, time_local: local(m.observed_at, h.tz),
      source: `${m.report_type}${m.superseded ? " (superseded by a correction)" : ""}`,
      temp_c: m.temp_c, temp_f: m.temp?.f_rounded ?? null, temp_f_exact: m.temp ? fmtFExact(m.temp) : "",
      dewpoint_f: m.dewpt_f, wind_dir: m.wind_dir_deg, wind_kt: m.wind_kt, gust_kt: m.gust_kt, raw: m.raw_text,
    }); // prettier-ignore
  }
  for (const r of h.readings) rows.push(pointRow(r, h.tz));
  return rows.sort(
    (a, b) => a.time_utc.localeCompare(b.time_utc) || a.source.localeCompare(b.source),
  );
}

function pointRow(r: HistoryPoint, tz: string): DayRow {
  return {
    time_utc: r.observed_at, time_local: local(r.observed_at, tz),
    source: r.qc_failed ? "5-minute (failed NWS quality check)" : "5-minute",
    temp_c: r.temp_c, temp_f: r.temp?.f_rounded ?? null, temp_f_exact: r.temp ? fmtFExact(r.temp) : "",
    dewpoint_f: cToFWhole(r.dewpt_c), wind_dir: r.wind_dir_deg, wind_kt: r.wind_kt, gust_kt: r.gust_kt, raw: r.raw_message ?? "",
  }; // prettier-ignore
}

export const CSV_COLUMNS = ["time_utc", "time_local", "source", "temp_c", "temp_f", "dewpoint_f", "wind_dir", "wind_kt", "gust_kt", "raw"] as const; // prettier-ignore

/** RFC 4180 cell; text a spreadsheet would run as a formula gets a leading apostrophe. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = String(v);
  if (/^[=+\-@]/.test(s) && typeof v === "string") s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toDayCsv(h: HistoryResponse): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const r of dayRows(h)) lines.push(CSV_COLUMNS.map((c) => csvCell(r[c])).join(","));
  return `${lines.join("\r\n")}\r\n`;
}

/** The chart's summary (also its accessible name). */
export function daySummary(h: HistoryResponse): string {
  const out: string[] = [];
  const t = (iso: string) => formatLocalTime(iso, h.tz);
  const m = h.highest_metar;
  if (m?.temp) out.push(`Highest hourly METAR ${m.temp.f_rounded}° at ${t(m.observed_at)} (${fmtFExact(m.temp)} °F).`);
  else out.push("No hourly METAR with a temperature for this day.");
  const f = h.highest_five_minute;
  if (f) {
    const before = h.metars.filter((x) => x.report_type === "METAR" && x.observed_at <= f.observed_at).at(-1);
    const after = h.metars.find((x) => x.report_type === "METAR" && x.observed_at > f.observed_at);
    const between = before && after ? `, between the ${t(before.observed_at)} and ${t(after.observed_at)} METARs` : "";
    out.push(`Highest 5-minute reading ${f.temp.f_rounded}° (${fmtFExact(f.temp)} °F) at ${t(f.observed_at)}${between}.`);
  } else {
    const why = fiveMinuteNote(h);
    if (why) out.push(why);
  }
  const c = h.cli;
  if (c.status === "ok" && c.max_f != null) out.push(`The ${c.covers.kind === "final" ? "final" : "intraday"} CLI reported ${c.max_f}° at ${cliTime(c.max_time_local, isDstDay(h))}.`);
  else out.push(c.reason ?? "No CLI for this day.");
  if (h.is_today) out.push("The day is not over: values so far.");
  return out.join(" ");
} // prettier-ignore
