import { BUOYS_SOURCE, buoysGeoJson } from "@/lib/buoys";
import { latestBuoys } from "@/lib/buoys-server";
import { logJson } from "@/lib/deploy";
import { premiumGate } from "@/lib/premium/server";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 16 (Premium): NOAA buoys and coastal stations with a reading in the last 3 hours, as
 * GeoJSON points for the live map's buoys & coast layer (MapV3's line: sea, air, wind). */
export async function GET() {
  const refused = await premiumGate("map-buoys");
  if (refused) return refused;
  try {
    const now = Date.now();
    const { rows, stations } = await latestBuoys(now);
    const geojson = buoysGeoJson(rows, stations, now);
    const latest = rows.map((r) => r.time).sort().at(-1) ?? null;
    return Response.json({ latest, source: BUOYS_SOURCE, geojson }, { headers: NO_STORE });
  } catch (err) {
    logJson("warn", "buoys unavailable", { error: err instanceof Error ? err.message : "unknown" });
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
} // prettier-ignore
