import "server-only";

import { RADAR_UA } from "./radar";
import { parseRealtime, SERIES_MS, WATER_URL, type WaterRow } from "./sea-breeze";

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
