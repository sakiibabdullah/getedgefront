/**
 * v4.1 Nearby detail (design design/v4/NearbyDetail.dc.html): the pure parts of the Nearby tab.
 * Values come only from the Premium nearby response; nothing here fills in a missing value.
 */
import type {
  NearbyEvent,
  NearbyEventKind,
  NearbyResponse,
  NearbySeries,
  NearbyStation,
} from "@/lib/premium/types";
import { formatLocalTime } from "@/lib/time";

export type SortMode = "distance" | "upwind" | "warmest";
export const SORT_KEY = "ef:nearby-sort";
export const SORT_LABEL: Record<SortMode, string> = {
  distance: "By distance",
  upwind: "Upwind first",
  warmest: "Warmest first",
};

/** The saved sort (localStorage may be unavailable: private mode, blocked storage). */
export function readSort(): SortMode {
  try {
    const v = typeof window === "undefined" ? null : window.localStorage.getItem(SORT_KEY);
    return v === "upwind" || v === "warmest" ? v : "distance";
  } catch {
    return "distance";
  }
}

export function saveSort(m: SortMode): void {
  try {
    window.localStorage.setItem(SORT_KEY, m);
  } catch {
    // not remembered; the choice still applies on this page
  }
}

const nowF = (s: NearbyStation) =>
  s.latest && !s.no_recent_reading ? s.latest.temp.f_rounded : null;

/** The settlement station first, always; then the chosen order (ties by distance, then id). */
export function sortRows(rows: NearbyStation[], mode: SortMode): NearbyStation[] {
  const home = rows.filter((r) => r.is_settlement);
  const rest = rows.filter((r) => !r.is_settlement);
  const byDist = (a: NearbyStation, b: NearbyStation) => a.distance_km - b.distance_km || a.station_id.localeCompare(b.station_id);
  rest.sort((a, b) => {
    if (mode === "upwind" && a.upwind !== b.upwind) return a.upwind ? -1 : 1;
    if (mode === "warmest") {
      const fa = nowF(a);
      const fb = nowF(b);
      if (fa !== fb) return fa === null ? 1 : fb === null ? -1 : fb - fa;
    }
    return byDist(a, b);
  });
  return [...home, ...rest];
} // prettier-ignore

/** "+1°", "−2°", "same", "—". */
export function vsText(n: number | null | undefined): string {
  if (n == null) return "—";
  return n === 0 ? "same" : `${n > 0 ? "+" : "−"}${Math.abs(n)}°`;
}

export function signed(n: number): string {
  return n > 0 ? `+${n}°` : n < 0 ? `−${Math.abs(n)}°` : "0°";
}

/** Degrees to rotate an up-pointing arrow so it points where the wind blows TO. */
export function arrowRotation(fromDeg: number): number {
  return (fromDeg + 180) % 360;
}

export function cloudsText(
  c: { cover: string; base_ft: number | null } | null | undefined,
): string {
  if (!c) return "—";
  return c.base_ft === null ? c.cover : `${c.cover} ${c.base_ft.toLocaleString("en-US")} ft`;
}

export function visText(v: number | null | undefined): string {
  if (v == null) return "—";
  return `${Number.isInteger(v) ? v : Number(v.toFixed(2))} mi`;
}

/** "+0.4", "−1.2" hPa; falling is shown in blue. */
export function hpaChange(h: number): { text: string; falling: boolean } {
  const r = Math.round(h * 10) / 10;
  return {
    text: r === 0 ? "0.0" : `${r > 0 ? "+" : "−"}${Math.abs(r).toFixed(1)}`,
    falling: r < 0,
  };
}

export const EVENT_COLOR: Record<NearbyEventKind, string> = {
  precip: "#1D4E89",
  wind: "#8A4100",
  temp: "#C24E12",
  pressure: "#1D4E89",
  sky: "#4A5552",
};

/** Line colours (the design's): the settlement station bold black, the others in this order. */
export const LINE_COLORS = ["#0A6E69", "#4B3C8E", "#1D4E89", "#C24E12", "#A3740B", "#6B4FA0", "#2E7D4F", "#7A5C3E"]; // prettier-ignore

export function lineColor(stationIds: string[], sid: string, settlement: string): string {
  if (sid === settlement) return "#101A1C";
  const others = stationIds.filter((x) => x !== settlement);
  return LINE_COLORS[others.indexOf(sid) % LINE_COLORS.length] ?? "#56625F";
}

/** The rules behind the events, in words (footnote). */
export const RULES_TEXT =
  "Changes detected in METAR/SPECI: rain, snow, drizzle or storms starting/stopping, gusts of 20 kt or more starting, peak winds, wind shifts of 45° or more (6 kt or more), temperature ±2° within 1 h, pressure ±1 hPa in 3 h, clouds lowering below 1,000 ft, visibility below 3 mi.";

export function upwindTile(d: NearbyResponse): { value: string; sub: string } {
  const s = d.summary;
  const basis = s?.upwind_basis ?? d.order.basis;
  if (basis === "missing") return { value: "—", sub: `no wind reading from ${d.station_id}` };
  if (basis !== "wind") return { value: "—", sub: "wind calm or variable" };
  const up = s?.upwind ?? [];
  const wind = d.order.wind_from_deg !== null ? `wind ${String(d.order.wind_from_deg).padStart(3, "0")}° · ` : "";
  return up.length
    ? { value: up.join(" · "), sub: `${wind}within ±45° of where the wind comes from` }
    : { value: "none", sub: `${wind}no nearby station in the upwind direction` };
} // prettier-ignore

export function rainTile(d: NearbyResponse, tz: string): { value: string; sub: string } {
  const p = d.summary?.precip ?? [];
  if (!p.length) return { value: "none", sub: "no precipitation in the latest reports" };
  const first = p[0]!;
  const since = first.since ? ` since ${formatLocalTime(first.since, tz)}` : "";
  return { value: `${p.length} station${p.length === 1 ? "" : "s"}`, sub: `${first.station_id} ${first.text.toLowerCase()}${since}` };
} // prettier-ignore

/** The value of a series at a time: the nearest point within 10 min, else null. */
export function valueAt(s: NearbySeries, ms: number, within = 10 * 60_000): number | null {
  let best: { d: number; f: number } | null = null;
  for (const p of s.points) {
    const d = Math.abs(Date.parse(p.t) - ms);
    if (d <= within && (!best || d < best.d)) best = { d, f: p.f };
  }
  return best ? best.f : null;
}

const listIds = (ids: string[]) =>
  ids.length <= 2 ? ids.join(" and ") : `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`;

/**
 * The chart's summary (its accessible name), from the data: which stations are warmer or cooler
 * than the settlement station now, and any station that changed 1° or more after one of its events.
 */
export function chartSummary(d: NearbyResponse, tz: string): string {
  const home = d.station_id;
  const rows = d.stations.filter((r) => !r.is_settlement && r.vs_settlement != null);
  const out: string[] = [];
  const groups = new Map<number, string[]>();
  for (const r of rows) {
    if (r.vs_settlement === 0) continue;
    groups.set(r.vs_settlement!, [...(groups.get(r.vs_settlement!) ?? []), r.station_id]);
  }
  const parts = [...groups.entries()].sort((a, b) => b[0] - a[0]).map(([n, ids]) => `${listIds(ids)} ${ids.length === 1 ? "is" : "are"} ${Math.abs(n)}° ${n > 0 ? "warmer" : "cooler"} than ${home}`);
  const same = rows.filter((r) => r.vs_settlement === 0).map((r) => r.station_id);
  if (same.length) parts.push(`${listIds(same)} ${same.length === 1 ? "reads" : "read"} the same as ${home}`);
  out.push(parts.length ? `${parts.join("; ")}.` : `No nearby reading to compare with ${home} now.`);
  for (const r of d.stations) {
    const s = d.series?.find((x) => x.station_id === r.station_id);
    const last = s?.points.at(-1);
    const ev = (r.events ?? []).find((e) => e.kind !== "temp");
    if (!s || !last || !ev) continue;
    const before = valueAt(s, Date.parse(ev.at));
    if (before === null) continue;
    const diff = Math.round(last.f - before);
    if (Math.abs(diff) >= 1) out.push(`${r.station_id} ${diff > 0 ? "rose" : "dropped"} ${Math.abs(diff)}° after "${ev.text.toLowerCase()}" at ${formatLocalTime(ev.at, tz)}.`);
  }
  return out.join(" ");
} // prettier-ignore

export function eventIds(e: NearbyEvent): string {
  return e.station_ids.join(" · ");
}
