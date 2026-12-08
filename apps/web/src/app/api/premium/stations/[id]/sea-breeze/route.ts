import sea from "@/generated/sea-breeze.json";
import { getObserved } from "@/lib/api";
import { logJson } from "@/lib/deploy";
import type { HfSeriesResponse } from "@/lib/premium/types";
import { internalGet, premiumGate } from "@/lib/premium/server";
import { buildSeaBreeze, type CoastalStation, type WaterRow, type WindRow } from "@/lib/sea-breeze";
import { waterRows } from "@/lib/sea-breeze-server";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const COASTAL = sea.stations as Record<string, CoastalStation>;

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

/** v3 Phase 16 (Premium): the sea-breeze panel of a coastal station. 404 for other stations. */
export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/premium/stations/[id]/sea-breeze">,
) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  const cfg = COASTAL[sid];
  if (!cfg) return Response.json({ error: "not_coastal" }, { status: 404, headers: NO_STORE });
  const refused = await premiumGate("sea-breeze");
  if (refused) return refused;
  const now = Date.now();
  const [water, wind] = await Promise.allSettled([waterRows(cfg.water.id, now), stationWind(sid)]);
  if (wind.status === "rejected") {
    logJson("warn", "sea-breeze station wind unavailable", { station: sid });
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
  if (water.status === "rejected") {
    logJson("warn", "sea-breeze water station unavailable", { station: cfg.water.id, error: water.reason instanceof Error ? water.reason.message : "unknown" }); // prettier-ignore
  }
  const rows: WaterRow[] = water.status === "fulfilled" ? water.value : [];
  const body = buildSeaBreeze(sid, cfg, sea, rows, wind.value.rows, wind.value.source, now);
  return Response.json(body, { headers: NO_STORE });
}
