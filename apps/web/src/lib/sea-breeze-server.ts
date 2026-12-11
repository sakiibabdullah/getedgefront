import "server-only";

import sea from "@/generated/sea-breeze.json";

import { getObserved } from "./api";
import { logJson } from "./deploy";
import type { HfSeriesResponse } from "./premium/types";
import { internalGet } from "./premium/server";
import { RADAR_UA } from "./radar";
import {
  buildSeaBreeze,
  type CoastalStation,
  parseRealtime,
  type SeaBreezeResponse,
  SERIES_MS,
  WATER_URL,
  type WaterRow,
  type WindRow,
} from "./sea-breeze";

const COASTAL = sea.stations as Record<string, CoastalStation>;

const TTL_MS = 10 * 60_000; // NOS/NDBC stations report every 6-10 minutes
const cache = new Map<string, { at: number; rows: WaterRow[] }>();

/** The water station's last day of readings, shared by every user. A failed refresh keeps the
 * previous copy (readings older than 3 hours are then dropped when the panel is built). */
export async function waterRows(id: string, now: number): Promise<WaterRow[]> {
  const hit = cache.get(id);
  if (hit && now - hit.at < TTL_MS) return hit.rows;
  try {
    const res = await fetch(WATER_URL(id), { cache: "no-store", headers: { "User-Agent": RADAR_UA }, signal: AbortSignal.timeout(10_000) }); // prettier-ignore
    if (!res.ok) throw new Error(String(res.status));
    const all = parseRealtime(await res.text());
    if (!all.length) throw new Error("not a realtime2 table");
    const rows = all.filter((r) => now - Date.parse(r.time) <= SERIES_MS + 3600_000);
    cache.set(id, { at: now, rows });
    return rows;
  } catch (err) {
    if (hit) return hit.rows;
    throw err;
  }
}

/** The station's own wind for the last 24 h: 5-minute data where the station is in the feed,
 * otherwise its METARs. */
async function stationWind(sid: string): Promise<{ rows: WindRow[]; source: string }> {
  const hf = await internalGet<HfSeriesResponse>(`/stations/${sid}/hf?hours=24`).catch(() => null);
  if (hf && hf.readings.length) {
    return {
      source: "5-minute ASOS data (FAA ASOS via NOAA MADIS)",
      rows: hf.readings.map((r) => ({ time: r.observed_at, dir: r.wind_dir_deg, kt: r.wind_kt, gust: r.gust_kt, tempF: r.temp?.f_rounded ?? (r.temp_c === null ? null : Math.round((r.temp_c * 9) / 5 + 32)) })), // prettier-ignore
    };
  }
  const obs = await getObserved(sid);
  if (!obs.ok) throw new Error(obs.error);
  return {
    source: "METAR reports (NOAA Aviation Weather Center)",
    rows: obs.data.points.map((p) => ({ time: p.observed_at, dir: p.wind_vrb ? null : p.wind_dir_deg, kt: p.wind_kt, gust: p.gust_kt, tempF: p.temp_f })), // prettier-ignore
  };
}

/** The sea-breeze panel's numbers for a coastal station; null for other stations. Throws when the
 * station's own wind can't be read; a water station that doesn't answer leaves its values empty. */
export async function seaBreezeFor(sid: string, now: number): Promise<SeaBreezeResponse | null> {
  const cfg = COASTAL[sid];
  if (!cfg) return null;
  const [water, wind] = await Promise.allSettled([waterRows(cfg.water.id, now), stationWind(sid)]);
  if (wind.status === "rejected") {
    logJson("warn", "sea-breeze station wind unavailable", { station: sid });
    throw wind.reason;
  }
  if (water.status === "rejected") {
    logJson("warn", "sea-breeze water station unavailable", { station: cfg.water.id, error: water.reason instanceof Error ? water.reason.message : "unknown" }); // prettier-ignore
  }
  const rows: WaterRow[] = water.status === "fulfilled" ? water.value : [];
  return buildSeaBreeze(sid, cfg, sea, rows, wind.value.rows, wind.value.source, now);
}
