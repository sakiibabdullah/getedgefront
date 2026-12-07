import "server-only";

import { parseTimes, RADAR_UA, RADAR_WMS } from "./radar";

const CAPS_TTL_MS = 60_000;
let caps: { at: number; times: number[] } | null = null;

/** NOAA's list of radar times, kept for a minute (one small request shared by every user). */
export async function radarTimes(now: number): Promise<number[]> {
  if (caps && now - caps.at < CAPS_TTL_MS) return caps.times;
  const res = await fetch(`${RADAR_WMS}?service=WMS&version=1.3.0&request=GetCapabilities`, {
    cache: "no-store",
    headers: { "User-Agent": RADAR_UA },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(String(res.status));
  const times = parseTimes(await res.text());
  caps = { at: now, times };
  return times;
}
