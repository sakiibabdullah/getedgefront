/**
 * v3 Phase 16 sea-breeze panel (Premium) for coastal stations: is the wind at the station coming
 * off the water, and how warm is the water nearby?
 *
 *  - Water side: the station's NOAA water station (data/sea_breeze.json, tools/build_sea_breeze.py),
 *    from its own NDBC realtime file (realtime2/{ID}.txt: about 45 days, newest first, "MM" =
 *    missing; wind m/s, temperatures °C, times UTC). NDBC's one-file summary leaves out sea and air
 *    temperature for NOS stations, so the per-station file is used.
 *  - "Off the water": the share of the 50 km upwind of the station that is water (Natural Earth
 *    1:10m coastline), looked up for the wind direction. Where the air has come from, not whether
 *    a sea breeze has formed.
 */
import { compass, toF, toKt } from "./buoys";

export const WATER_URL = (id: string) =>
  `https://www.ndbc.noaa.gov/data/realtime2/${encodeURIComponent(id.toUpperCase())}.txt`;
/** Older than this, a water reading isn't shown. */
export const WATER_MAX_AGE_MS = 3 * 3600_000;
/** How far back the wind chart goes. */
export const SERIES_MS = 24 * 3600_000;

export interface WaterRow {
  time: string;
  windDir: number | null;
  windMs: number | null;
  gustMs: number | null;
  airC: number | null;
  seaC: number | null;
  /** The rest of the realtime file, for the map's station popup (v3 Phase 16 buoy detail). */
  dewC: number | null;
  waveM: number | null; // significant wave height
  waveS: number | null; // dominant wave period
  waveDir: number | null; // direction the dominant waves come from
  presHpa: number | null;
  tendHpa: number | null; // pressure change over the last 3 hours
  visNmi: number | null;
  tideFt: number | null; // water level vs mean lower low water
}

/** A row of the station's own wind (5-minute data or METARs). */
export interface WindRow {
  time: string;
  dir: number | null;
  kt: number | null;
  gust: number | null;
  tempF: number | null;
}

export type Fetch = "water" | "partly" | "land";

export interface CoastalStation {
  kind: "sea" | "lake";
  lat: number;
  lon: number;
  water: {
    id: string;
    name: string;
    owner: string;
    lat: number;
    lon: number;
    km: number;
    bearing: number;
    why: string;
  };
  /** The nearest NOAA offshore buoy reporting sea temperature and waves (tools/build_sea_breeze.py);
   * null when none within 150 km reported at build time. */
  buoy: { id: string; name: string; owner: string; lat: number; lon: number; km: number; bearing: number } | null; // prettier-ignore
  water_share: number[];
}

export interface SeaBreezeResponse {
  station_id: string;
  kind: "sea" | "lake";
  upwind_km: number;
  step_deg: number;
  water_share: number[];
  water: {
    id: string;
    name: string;
    owner: string;
    km: number;
    compass: string;
    sea_f: number | null;
    sea_at: string | null;
    air_f: number | null;
    wind_dir: number | null;
    wind_kt: number | null;
    gust_kt: number | null;
    wind_at: string | null;
    measures_sea: boolean;
  };
  now: {
    time: string;
    dir: number | null;
    kt: number | null;
    gust: number | null;
    temp_f: number | null;
    share: number | null;
  } | null;
  wind: { time: string; dir: number | null; kt: number | null; share: number | null }[];
  sources: { station: string; water: string; coastline: string };
}

/** realtime2 rows, oldest first. Columns are found by name in the first header line. */
export function parseRealtime(text: string): WaterRow[] {
  const lines = text.split(/\r?\n/);
  const head = (lines[0] ?? "").replace(/^#/, "").trim().split(/\s+/);
  const col = (n: string) => head.indexOf(n);
  const year = col("YY") >= 0 ? col("YY") : col("YYYY");
  if (year < 0 || ["MM", "DD", "hh", "mm"].some((n) => col(n) < 0)) return [];
  const out: WaterRow[] = [];
  for (const line of lines.slice(1)) {
    if (!line.trim() || line.startsWith("#")) continue;
    const f = line.trim().split(/\s+/);
    const num = (n: string) => {
      const i = col(n);
      const v = i < 0 ? "MM" : f[i];
      return v === undefined || v === "MM" || !Number.isFinite(Number(v)) ? null : Number(v);
    };
    const [Y, Mo, D, h, mi] = [year, col("MM"), col("DD"), col("hh"), col("mm")].map((i) => Number(f[i])); // prettier-ignore
    const t = Date.UTC(Y!, Mo! - 1, D!, h!, mi!);
    if (!Number.isFinite(t)) continue;
    out.push({ time: new Date(t).toISOString(), windDir: num("WDIR"), windMs: num("WSPD"), gustMs: num("GST"), airC: num("ATMP"), seaC: num("WTMP"),
      dewC: num("DEWP"), waveM: num("WVHT"), waveS: num("DPD"), waveDir: num("MWD"), presHpa: num("PRES"), tendHpa: num("PTDY"), visNmi: num("VIS"), tideFt: num("TIDE") }); // prettier-ignore
  }
  return out.sort((a, b) => a.time.localeCompare(b.time));
}

/** Water share (%) for a wind direction: the nearest 10° step. Null for calm or variable wind. */
export function shareFor(share: number[], dir: number | null, kt: number | null): number | null {
  if (dir === null || kt === null || kt === 0 || !share.length) return null;
  const step = 360 / share.length;
  return share[Math.round((((dir % 360) + 360) % 360) / step) % share.length] ?? null;
}

export function fetchOf(pct: number | null): Fetch | null {
  if (pct === null) return null;
  return pct >= 50 ? "water" : pct >= 25 ? "partly" : "land";
}

/** Directions (centre of each step) whose water share is at least 50%, as compass ranges:
 * "ENE–SSE" or "NNE–ESE, W". */
export function waterSectors(share: number[]): string {
  const step = 360 / share.length;
  const on = share.map((v) => v >= 50);
  if (!on.some(Boolean)) return "";
  if (on.every(Boolean)) return "all directions";
  const start = on.findIndex((v, i) => v && !on[(i - 1 + on.length) % on.length]);
  const runs: [number, number][] = [];
  for (let k = 0; k < on.length; k++) {
    const i = (start + k) % on.length;
    if (!on[i]) continue;
    const prev = (i - 1 + on.length) % on.length;
    if (on[prev] && runs.length) runs[runs.length - 1]![1] = i;
    else runs.push([i, i]);
  }
  return runs
    .map(([a, b]) => [compass(a * step), compass(b * step)])
    .map(([a, b]) => (a === b ? a : `${a}–${b}`))
    .join(", ");
}

/** "NOAA NOS", "NOAA NOS PORTS", "NOAA NDBC", "NOAA NWS" (NWS offices are named in full by NDBC). */
export const ownerLabel = (owner: string) =>
  owner.startsWith("NWS ") ? "NOAA NWS" : owner.startsWith("NOAA") ? owner : `NOAA ${owner}`;

/** The panel's numbers from the water station's rows and the station's own wind rows. */
export function buildSeaBreeze(
  sid: string,
  cfg: CoastalStation,
  meta: { upwind_km: number; step_deg: number; coastline: string },
  water: WaterRow[],
  wind: WindRow[],
  stationSource: string,
  now: number,
): SeaBreezeResponse {
  const fresh = water.filter((r) => {
    const age = now - Date.parse(r.time);
    return age <= WATER_MAX_AGE_MS && age > -15 * 60_000;
  });
  const last = <K extends keyof WaterRow>(k: K) => [...fresh].reverse().find((r) => r[k] !== null);
  const sea = last("seaC");
  const air = last("airC");
  const w = last("windMs");
  const recent = wind.filter((r) => now - Date.parse(r.time) <= SERIES_MS);
  const latest = recent.at(-1);
  const share = cfg.water_share;
  return {
    station_id: sid,
    kind: cfg.kind,
    upwind_km: meta.upwind_km,
    step_deg: meta.step_deg,
    water_share: share,
    water: {
      id: cfg.water.id,
      name: cfg.water.name,
      owner: cfg.water.owner,
      km: cfg.water.km,
      compass: compass(cfg.water.bearing),
      sea_f: sea ? toF(sea.seaC!) : null,
      sea_at: sea?.time ?? null,
      air_f: air ? toF(air.airC!) : null,
      wind_dir: w?.windDir ?? null,
      wind_kt: w ? toKt(w.windMs!) : null,
      gust_kt: w && w.gustMs !== null ? toKt(w.gustMs) : null,
      wind_at: w?.time ?? null,
      measures_sea: water.some((r) => r.seaC !== null),
    },
    now:
      latest && now - Date.parse(latest.time) <= WATER_MAX_AGE_MS
        ? { time: latest.time, dir: latest.dir, kt: latest.kt, gust: latest.gust, temp_f: latest.tempF, share: shareFor(share, latest.dir, latest.kt) } // prettier-ignore
        : null,
    wind: recent.map((r) => ({ time: r.time, dir: r.dir, kt: r.kt, share: shareFor(share, r.dir, r.kt) })), // prettier-ignore
    sources: {
      station: stationSource,
      water: `NOAA National Data Buoy Center, station ${cfg.water.id} (${ownerLabel(cfg.water.owner)})`,
      coastline: meta.coastline,
    },
  };
}
