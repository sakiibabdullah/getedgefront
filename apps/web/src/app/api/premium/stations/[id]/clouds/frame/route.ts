import registry from "@/generated/stations.json";
import { getStation } from "@/lib/api";
import { type CloudKind, KIND_LAYER, LOOP_HALF_KM, LOOP_WINDOW_MS } from "@/lib/clouds";
import { premiumGate } from "@/lib/premium/server";
import { bbox, frameUrl, RADAR_UA, validFrameTime } from "@/lib/radar";

const KNOWN = new Set(registry.stations.map((s) => s.id));
const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 16 (Premium): one satellite frame around the station (PNG from NOAA nowCOAST),
 * `?t=<ISO time>&kind=ir|vis`. */
export async function GET(
  req: Request,
  ctx: RouteContext<"/api/premium/stations/[id]/clouds/frame">,
) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  const q = new URL(req.url).searchParams;
  const t = validFrameTime(q.get("t"), Date.now(), LOOP_WINDOW_MS);
  const kind = q.get("kind") as CloudKind | null;
  if (!KNOWN.has(sid) || t === null || (kind !== "ir" && kind !== "vis")) {
    return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const refused = await premiumGate("clouds-frame");
  if (refused) return refused;
  const st = await getStation(sid);
  const { lat, lon } = st.ok ? st.data.station : { lat: null, lon: null };
  if (lat === null || lon === null) {
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
  const { wms, layer } = KIND_LAYER[kind];
  try {
    const res = await fetch(frameUrl(bbox(lat, lon, LOOP_HALF_KM).box, t, wms, layer), {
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
