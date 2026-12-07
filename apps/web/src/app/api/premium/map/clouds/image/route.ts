import { CLOUDS_LAYER, CLOUDS_WMS } from "@/lib/clouds";
import { premiumGate } from "@/lib/premium/server";
import { parseMapView, RADAR_UA, validFrameTime, wmsViewUrl } from "@/lib/radar";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 16 (Premium): the GOES infrared picture for the live map's current view (one PNG per
 * view, from NOAA nowCOAST, in Web Mercator). `?bbox=W,S,E,N&w=&h=&t=ISO`. The browser turns
 * clear sky see-through (lib/clouds.ts cloudsToAlpha). */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const view = parseMapView(q);
  const t = validFrameTime(q.get("t"), Date.now());
  if (!view || t === null) {
    return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  }
  const refused = await premiumGate("map-clouds-image");
  if (refused) return refused;
  try {
    const res = await fetch(wmsViewUrl(CLOUDS_WMS, CLOUDS_LAYER, view.box, view.w, view.h, t), {
      cache: "no-store",
      headers: { "User-Agent": RADAR_UA },
      signal: AbortSignal.timeout(10_000),
    });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/png")) throw new Error(String(res.status));
    return new Response(await res.arrayBuffer(), { headers: { ...NO_STORE, "Content-Type": "image/png" } });
  } catch {
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
} // prettier-ignore
