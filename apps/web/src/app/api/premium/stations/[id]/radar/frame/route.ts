import registry from "@/generated/stations.json";
import { getStation } from "@/lib/api";
import { premiumGate } from "@/lib/premium/server";
import { bbox, frameUrl, RADAR_UA, validFrameTime } from "@/lib/radar";

const KNOWN = new Set(registry.stations.map((s) => s.id));
const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 15 (Premium): one radar frame around the station (PNG from NOAA nowCOAST). Like every
 * Premium answer it is `private, no-store`; the loop keeps its 12 frames while it is on screen. */
export async function GET(
  req: Request,
  ctx: RouteContext<"/api/premium/stations/[id]/radar/frame">,
) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  const t = validFrameTime(new URL(req.url).searchParams.get("t"), Date.now());
  if (!KNOWN.has(sid) || t === null) {
    return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const refused = await premiumGate("radar-frame");
  if (refused) return refused;
  const st = await getStation(sid);
  if (!st.ok || st.data.station.lat === null || st.data.station.lon === null) {
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
  try {
    const res = await fetch(frameUrl(bbox(st.data.station.lat, st.data.station.lon).box, t), {
      cache: "no-store",
      headers: { "User-Agent": RADAR_UA },
      signal: AbortSignal.timeout(8000),
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/png")) throw new Error(String(res.status));
    return new Response(await res.arrayBuffer(), {
      headers: {
        "content-type": "image/png",
        "Cache-Control": "private, no-store",
        Vary: "Cookie",
      },
    });
  } catch {
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
