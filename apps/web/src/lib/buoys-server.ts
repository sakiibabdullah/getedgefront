import "server-only";

import {
  BUOYS_META_URL,
  BUOYS_OBS_URL,
  type BuoyObs,
  parseLatest,
  parseStations,
  type StationMeta,
} from "./buoys";
import { RADAR_UA } from "./radar";

const OBS_TTL_MS = 10 * 60_000; // NDBC's own cache time for the file
const META_TTL_MS = 24 * 3600_000; // station names and owners rarely change
let obs: { at: number; rows: BuoyObs[] } | null = null;
let meta: { at: number; stations: Map<string, StationMeta> } | null = null;

async function get(url: string): Promise<string> {
  const res = await fetch(url, { cache: "no-store", headers: { "User-Agent": RADAR_UA }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(String(res.status));
  return res.text();
} // prettier-ignore

/** The latest NDBC readings and the station list, shared by every user. A failed refresh keeps the
 * previous copy (the map then drops readings older than 3 hours by itself). */
export async function latestBuoys(now: number): Promise<{ rows: BuoyObs[]; stations: Map<string, StationMeta> }> {
  const tasks: Promise<void>[] = [];
  if (!obs || now - obs.at >= OBS_TTL_MS) {
    tasks.push(get(BUOYS_OBS_URL).then((t) => {
      const rows = parseLatest(t);
      if (!rows.length) throw new Error("not a latest_obs table");
      obs = { at: now, rows };
    }));
  }
  if (!meta || now - meta.at >= META_TTL_MS) {
    tasks.push(get(BUOYS_META_URL).then((t) => {
      const stations = parseStations(t);
      if (!stations.size) throw new Error("no stations");
      meta = { at: now, stations };
    }));
  }
  const results = await Promise.allSettled(tasks);
  if (!obs || !meta) {
    const failed = results.find((r) => r.status === "rejected");
    throw failed && failed.status === "rejected" ? failed.reason : new Error("buoys unavailable");
  }
  return { rows: obs.rows, stations: meta.stations };
} // prettier-ignore
