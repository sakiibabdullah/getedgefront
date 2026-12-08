import "server-only";

import { FRONTS_URL, type Fronts, parseFronts } from "./fronts";
import { RADAR_UA } from "./radar";

const TTL_MS = 10 * 60_000; // WPC issues every 3 hours; 10 minutes picks a new one up soon enough
const KEEP_MS = 6 * 3600_000; // NOAA unreachable: the last analysis we have, up to 6 hours old
let cache: { at: number; fronts: Fronts } | null = null;

/** The latest WPC surface analysis, shared by every user (one small request per 10 minutes). */
export async function latestFronts(now: number): Promise<Fronts> {
  if (cache && now - cache.at < TTL_MS) return cache.fronts;
  try {
    const res = await fetch(FRONTS_URL, {
      cache: "no-store",
      headers: { "User-Agent": RADAR_UA },
      signal: AbortSignal.timeout(15_000), // tgftp can be slow (a CI run saw > 8 s)
    });
    if (!res.ok) throw new Error(String(res.status));
    const fronts = parseFronts(await res.text(), now);
    if (!fronts) throw new Error("not a CODSUS bulletin");
    cache = { at: now, fronts };
    return fronts;
  } catch (err) {
    if (cache && now - Date.parse(cache.fronts.valid) < KEEP_MS) return cache.fronts;
    throw err;
  }
}
