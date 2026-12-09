import { buoyDetail } from "@/lib/buoy-detail";
import { isNoaa } from "@/lib/buoys";
import { latestBuoys } from "@/lib/buoys-server";
import { logJson } from "@/lib/deploy";
import { premiumGate } from "@/lib/premium/server";
import { waterRows } from "@/lib/sea-breeze-server";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const ID = /^[A-Z0-9]{4,7}$/;

/** v3 Phase 16 (Premium): everything one NOAA buoy or coastal station reported in the last 3 hours
 * (plus 24 hours of sea and air temperature), for the map's station popup. NOAA stations only. */
export async function GET(_req: Request, ctx: RouteContext<"/api/premium/map/buoys/[id]">) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  if (!ID.test(sid)) return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  const refused = await premiumGate("map-buoy");
  if (refused) return refused;
  const now = Date.now();
  try {
    const { stations } = await latestBuoys(now);
    const meta = stations.get(sid.toLowerCase());
    if (!meta || !isNoaa(meta.owner)) {
      return Response.json({ error: "not_found" }, { status: 404, headers: NO_STORE });
    }
    return Response.json(buoyDetail(sid, await waterRows(sid, now), now), { headers: NO_STORE });
  } catch (err) {
    logJson("warn", "buoy detail unavailable", { station: sid, error: err instanceof Error ? err.message : "unknown" }); // prettier-ignore
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
} // prettier-ignore
