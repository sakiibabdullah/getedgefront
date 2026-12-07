import registry from "@/generated/stations.json";
import { getStation } from "@/lib/api";
import { logJson } from "@/lib/deploy";
import { premiumGate } from "@/lib/premium/server";
import { bbox, pickFrames, RADAR_SOURCE } from "@/lib/radar";
import { radarTimes } from "@/lib/radar-server";

const KNOWN = new Set(registry.stations.map((s) => s.id));
const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };
/** v3 Phase 15 (Premium): the radar loop's frame times and the picture's extent. */
export async function GET(_req: Request, ctx: RouteContext<"/api/premium/stations/[id]/radar">) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  if (!KNOWN.has(sid)) {
    return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const refused = await premiumGate("radar");
  if (refused) return refused;
  const st = await getStation(sid);
  if (!st.ok || st.data.station.lat === null || st.data.station.lon === null) {
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
  const now = Date.now();
  let frames: number[];
  try {
    frames = pickFrames(await radarTimes(now), now);
  } catch (err) {
    logJson("warn", "radar times unavailable", { error: err instanceof Error ? err.message : "unknown" }); // prettier-ignore
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
  const { box, kmPerPx } = bbox(st.data.station.lat, st.data.station.lon);
  return Response.json(
    {
      station_id: sid,
      frames: frames.map((t) => new Date(t).toISOString()),
      bbox: box,
      km_per_px: kmPerPx,
      source: RADAR_SOURCE,
    },
    { headers: NO_STORE },
  );
}
