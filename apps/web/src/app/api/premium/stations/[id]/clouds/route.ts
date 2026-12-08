import registry from "@/generated/stations.json";
import { getStation } from "@/lib/api";
import {
  CLOUDS_SOURCE,
  CLOUDS_VIS_SOURCE,
  CLOUDS_WMS,
  LOOP_FRAMES,
  LOOP_HALF_KM,
  LOOP_STEP_MIN,
  LOOP_WINDOW_MS,
  sunAltitude,
} from "@/lib/clouds";
import { logJson } from "@/lib/deploy";
import { premiumGate } from "@/lib/premium/server";
import { bbox, pickFrames } from "@/lib/radar";
import { wmsTimes } from "@/lib/radar-server";

const KNOWN = new Set(registry.stations.map((s) => s.id));
const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 16 (Premium): the satellite loop's frame times (12, every 15 minutes), the picture's
 * extent, and the sun's height at the station for each frame (the visible picture is dark at
 * night, so the page starts on infrared then). Infrared and visible share NOAA's times. */
export async function GET(_req: Request, ctx: RouteContext<"/api/premium/stations/[id]/clouds">) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  if (!KNOWN.has(sid)) {
    return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const refused = await premiumGate("clouds-loop");
  if (refused) return refused;
  const st = await getStation(sid);
  const { lat, lon } = st.ok ? st.data.station : { lat: null, lon: null };
  if (lat === null || lon === null) {
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
  const now = Date.now();
  let frames: number[];
  try {
    frames = pickFrames(await wmsTimes(CLOUDS_WMS, now), now, LOOP_FRAMES, LOOP_STEP_MIN, LOOP_WINDOW_MS); // prettier-ignore
  } catch (err) {
    logJson("warn", "satellite times unavailable", { error: err instanceof Error ? err.message : "unknown" }); // prettier-ignore
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
  const { box, kmPerPx } = bbox(lat, lon, LOOP_HALF_KM);
  return Response.json(
    {
      station_id: sid,
      frames: frames.map((t) => new Date(t).toISOString()),
      sun: frames.map((t) => Math.round(sunAltitude(lat, lon, t))),
      bbox: box,
      km_per_px: kmPerPx,
      source: { ir: CLOUDS_SOURCE, vis: CLOUDS_VIS_SOURCE },
    },
    { headers: NO_STORE },
  );
}
