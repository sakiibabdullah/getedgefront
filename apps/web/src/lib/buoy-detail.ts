/**
 * v3 Phase 16 (owner 2026-12-09): everything a NOAA buoy or coastal station reported, for the
 * live map's station popup. NDBC's one-file summary (the layer) leaves out sea and air
 * temperature for NOS stations; the station's own realtime file (lib/sea-breeze.ts parseRealtime)
 * has every value. Each value is the station's newest one in the last 3 hours, with its own time.
 */
import { compass, toF, toKt } from "./buoys";
import { WATER_MAX_AGE_MS, type WaterRow } from "./sea-breeze";

export interface Timed<T> {
  value: T;
  time: string;
}

export interface BuoyDetailResponse {
  id: string;
  latest: {
    sea_f: Timed<number> | null;
    air_f: Timed<number> | null;
    dew_f: Timed<number> | null;
    wind: Timed<{ dir: number | null; kt: number; gust_kt: number | null }> | null;
    waves: Timed<{ ft: number; period_s: number | null; dir: number | null }> | null;
    pressure: Timed<{ hpa: number; change_3h: number | null }> | null;
    vis_nmi: Timed<number> | null;
    water_level_ft: Timed<number> | null;
  };
  /** Sea and air temperature over the last 24 hours, oldest first (one point an hour at most). */
  series: { time: string; sea_f: number | null; air_f: number | null }[];
  source: string;
}

const DAY_MS = 24 * 3600_000;

export function buoyDetail(id: string, rows: WaterRow[], now: number): BuoyDetailResponse {
  const fresh = rows.filter((r) => {
    const age = now - Date.parse(r.time);
    return age <= WATER_MAX_AGE_MS && age > -15 * 60_000;
  });
  const newest = <K extends keyof WaterRow>(k: K) =>
    [...fresh].reverse().find((r) => r[k] !== null);
  const timed = <T>(r: WaterRow | undefined, v: (r: WaterRow) => T): Timed<T> | null => (r ? { value: v(r), time: r.time } : null); // prettier-ignore
  const sea = newest("seaC");
  const air = newest("airC");
  const dew = newest("dewC");
  const wind = newest("windMs");
  const wave = newest("waveM");
  const pres = newest("presHpa");
  const vis = newest("visNmi");
  const tide = newest("tideFt");
  // one point an hour: the first reading in each hour that has a temperature
  const hours = new Map<string, WaterRow>();
  for (const r of rows) {
    if (now - Date.parse(r.time) > DAY_MS || (r.seaC === null && r.airC === null)) continue;
    const h = r.time.slice(0, 13);
    if (!hours.has(h)) hours.set(h, r);
  }
  return {
    id,
    latest: {
      sea_f: timed(sea, (r) => toF(r.seaC!)),
      air_f: timed(air, (r) => toF(r.airC!)),
      dew_f: timed(dew, (r) => toF(r.dewC!)),
      wind: timed(wind, (r) => ({ dir: r.windDir, kt: toKt(r.windMs!), gust_kt: r.gustMs === null ? null : toKt(r.gustMs) })), // prettier-ignore
      waves: timed(wave, (r) => ({ ft: Math.round(r.waveM! * 3.28084 * 10) / 10, period_s: r.waveS, dir: r.waveDir })), // prettier-ignore
      pressure: timed(pres, (r) => ({ hpa: r.presHpa!, change_3h: r.tendHpa })),
      vis_nmi: timed(vis, (r) => r.visNmi!),
      water_level_ft: timed(tide, (r) => r.tideFt!),
    },
    series: [...hours.values()].map((r) => ({ time: r.time, sea_f: r.seaC === null ? null : toF(r.seaC), air_f: r.airC === null ? null : toF(r.airC) })), // prettier-ignore
    source: `NOAA National Data Buoy Center, station ${id} realtime file`,
  };
}

/** The popup's lines, in plain words; a value the station doesn't report is left out. */
export function detailLines(d: BuoyDetailResponse): string[] {
  const l = d.latest;
  const out: string[] = [];
  const temps = [
    l.sea_f && `Sea ${l.sea_f.value}°F`,
    l.air_f && `air ${l.air_f.value}°F`,
    l.dew_f && `dew point ${l.dew_f.value}°F`,
  ].filter(Boolean) as string[];
  if (temps.length) out.push(temps.join(" · ").replace(/^./, (c) => c.toUpperCase()));
  if (l.wind) {
    const w = l.wind.value;
    out.push(
      w.kt === 0
        ? "Wind calm"
        : `Wind ${w.dir === null ? "" : `${compass(w.dir)} `}${w.kt} kt${w.gust_kt !== null && w.gust_kt > w.kt ? `, gusts ${w.gust_kt}` : ""}`,
    );
  }
  if (l.waves) {
    const v = l.waves.value;
    out.push(`Waves ${v.ft.toFixed(1)} ft${v.period_s !== null ? ` every ${Math.round(v.period_s)} s` : ""}${v.dir !== null ? ` from ${compass(v.dir)}` : ""}`); // prettier-ignore
  }
  if (l.pressure) {
    const p = l.pressure.value;
    const c = p.change_3h;
    const trend =
      c === null
        ? ""
        : c === 0
          ? ", steady over 3 h"
          : `, ${c > 0 ? "up" : "down"} ${Math.abs(c).toFixed(1)} in 3 h`;
    out.push(`Pressure ${p.hpa.toFixed(1)} hPa${trend}`);
  }
  if (l.vis_nmi) out.push(`Visibility ${l.vis_nmi.value} nmi`);
  if (l.water_level_ft) {
    const t = l.water_level_ft.value;
    out.push(
      `Water level ${t >= 0 ? "+" : "−"}${Math.abs(t).toFixed(1)} ft vs mean lower low water`,
    );
  }
  return out;
}

/** The newest time among the values shown. */
export function newestTime(d: BuoyDetailResponse): string | null {
  return Object.values(d.latest).reduce<string | null>((m, v) => (v && (!m || v.time > m) ? v.time : m), null); // prettier-ignore
}
