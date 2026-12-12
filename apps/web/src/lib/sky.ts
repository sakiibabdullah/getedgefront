/**
 * v4 Part B, Sun & sky (design design/v4/SunSky.dc.html): the pure parts of the card and the
 * header line. Sun times come from lib/sun.ts (NOAA equations, free); sky cover and hourly
 * temperatures only from the Premium response. Nothing is filled in: an hour without a report
 * stays empty.
 */
import type { SkyCover, SkyResponse } from "@/lib/premium/types";
import { durationText, type SunDay, sunDay } from "@/lib/sun";
import { formatLocalTime } from "@/lib/time";

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

export const COVER_TEXT: Record<SkyCover, string> = {
  CLR: "Clear",
  FEW: "Few clouds",
  SCT: "Scattered clouds",
  BKN: "Broken clouds",
  OVC: "Overcast",
  VV: "Sky obscured",
};

/** Cell shading by METAR cover (design opacities). */
export const COVER_ALPHA: Record<SkyCover, number> = { CLR: 0.1, FEW: 0.25, SCT: 0.44, BKN: 0.66, OVC: 0.85, VV: 0.85 }; // prettier-ignore

/** NBM %: the design's ramp, 10% → 0.18 … 60% → 0.55. */
export function pctAlpha(pct: number): number {
  return Math.round((0.1 + 0.0075 * Math.max(0, Math.min(100, pct))) * 100) / 100;
}

/** The climate day (local standard time midnight to midnight, the CLI day) holding `now`. */
export function climateDay(now: number, stdOffsetMin: number): { start: number; end: number; ymd: [number, number, number] } {
  const lst = new Date(now + stdOffsetMin * 60_000);
  const ymd: [number, number, number] = [lst.getUTCFullYear(), lst.getUTCMonth() + 1, lst.getUTCDate()];
  const start = Date.UTC(ymd[0], ymd[1] - 1, ymd[2]) - stdOffsetMin * 60_000;
  return { start, end: start + DAY, ymd };
} // prettier-ignore

export interface SunNow {
  day: SunDay;
  /** daylight still to come today (ms); null when the sun doesn't rise or set today */
  left: number | null;
  phase: "before" | "day" | "after" | "none";
}

export function sunNow(lat: number, lon: number, now: number, stdOffsetMin: number): SunNow {
  const day = sunDay(lat, lon, ...climateDay(now, stdOffsetMin).ymd);
  const { sunrise, sunset } = day;
  if (sunrise === null || sunset === null) return { day, left: null, phase: "none" };
  if (now < sunrise) return { day, left: sunset - sunrise, phase: "before" };
  if (now >= sunset) return { day, left: 0, phase: "after" };
  return { day, left: sunset - now, phase: "day" };
}

/** "☀ 7:03 AM – 5:31 PM · 3 h 34 min daylight left" (the free part of the header line). */
export function sunLine(s: SunNow, tz: string): string {
  const { sunrise, sunset } = s.day;
  if (sunrise === null || sunset === null) return "☀ no sunrise or sunset today";
  const span = `☀ ${t(sunrise, tz)} – ${t(sunset, tz)}`;
  if (s.phase === "after") return `${span} · sun has set`;
  if (s.phase === "before") return `${span} · ${durationText(s.left!)} of daylight today`;
  return `${span} · ${durationText(s.left!)} daylight left`;
}

export function t(ms: number, tz: string): string {
  return formatLocalTime(new Date(ms).toISOString(), tz);
}

/** "12–3 PM" / "11 AM–2 PM": the usual-high band in station clock time. */
export function hourRange(startMs: number, endMs: number, tz: string): string {
  const fmt = (ms: number) => t(ms, tz).replace(":00", "");
  const [a, b] = [fmt(startMs), fmt(endMs)];
  const [aH, aP] = a.split(" ");
  const [bH, bP] = b.split(" ");
  return aP === bP ? `${aH}–${bH} ${bP}` : `${a}–${b}`;
}

const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; // prettier-ignore

/**
 * The summary under the chart (also the chart's accessible name). Free visitors get the sun part
 * only; the sky parts need the Premium response.
 */
export function summary(sid: string, s: SunNow, tz: string, sky: SkyResponse | null): string {
  const out: string[] = [];
  const { sunrise, sunset } = s.day;
  if (sunrise === null || sunset === null) out.push("The sun does not rise or set today.");
  else if (s.phase === "after") out.push(`The sun set at ${t(sunset, tz)}.`);
  else if (s.phase === "before") out.push(`Sunrise at ${t(sunrise, tz)}, ${durationText(s.left!)} of daylight today.`);
  else out.push(`${durationText(s.left!)} of daylight left, sunset ${t(sunset, tz)}.`);
  if (sky) {
    const now = sky.sky_now;
    out.push(now ? `Sky ${COVER_TEXT[now.cover].toLowerCase()} at the ${t(Date.parse(now.observed_at), tz)} ${now.report_type} (${now.group}).` : "No sky report yet this climate day.");
    const r = sky.nbm_rest_of_day;
    if (r) out.push(`NBM shows ${r.min_pct === r.max_pct ? `${r.min_pct}%` : `${r.min_pct}–${r.max_pct}%`} cloud for the rest of the day, most at ${t(Date.parse(r.peak_at), tz)}.`);
    const hi = highestObserved(sky);
    if (hi) out.push(`Highest METAR so far ${hi.temp.f_rounded}° at ${t(Date.parse(hi.observed_at), tz)}.`);
    const u = sky.usual_high;
    if (u) {
      const start = Date.parse(sky.climate_day_start);
      out.push(`${sid} usually reaches its high ${hourRange(start + u.start_minute * 60_000, start + u.end_minute * 60_000, tz)} in ${MONTH[u.month - 1]} (${u.first_year}–${u.last_year}).`);
    }
  }
  out.push(sky ? "Sun times: NOAA solar calculation; sky: METAR and NBM." : "Sun times: NOAA solar calculation.");
  return out.join(" ");
} // prettier-ignore

/** The first report with the highest whole-°F value (B9 rounding, as the API sends it). */
export function highestObserved(sky: SkyResponse): SkyResponse["observed_temps"][number] | null {
  let best: SkyResponse["observed_temps"][number] | null = null;
  for (const o of sky.observed_temps) if (!best || o.temp.f_rounded > best.temp.f_rounded) best = o;
  return best;
}
