import "server-only";

import { parseTimes, RADAR_UA, RADAR_WMS } from "./radar";

const CAPS_TTL_MS = 60_000;
const caps = new Map<string, { at: number; times: number[] }>();

/** A NOAA WMS service's list of times, kept for a minute (one small request shared by every user). */
export async function wmsTimes(wms: string, now: number): Promise<number[]> {
  const hit = caps.get(wms);
  if (hit && now - hit.at < CAPS_TTL_MS) return hit.times;
  const res = await fetch(`${wms}?service=WMS&version=1.3.0&request=GetCapabilities`, {
    cache: "no-store",
    headers: { "User-Agent": RADAR_UA },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(String(res.status));
  const times = parseTimes(await res.text());
  caps.set(wms, { at: now, times });
  return times;
}

/** NOAA's list of radar times. */
export const radarTimes = (now: number) => wmsTimes(RADAR_WMS, now);
