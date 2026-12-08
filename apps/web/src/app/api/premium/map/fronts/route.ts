import { logJson } from "@/lib/deploy";
import { FRONTS_SOURCE, frontsGeoJson } from "@/lib/fronts";
import { latestFronts } from "@/lib/fronts-server";
import { premiumGate } from "@/lib/premium/server";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 16 (Premium): WPC's latest surface analysis as GeoJSON for the live map's fronts
 * layer (fronts as lines, highs and lows as points), with its analysis time and source. */
export async function GET() {
  const refused = await premiumGate("map-fronts");
  if (refused) return refused;
  try {
    const f = await latestFronts(Date.now());
    return Response.json({ valid: f.valid, source: FRONTS_SOURCE, geojson: frontsGeoJson(f) }, { headers: NO_STORE });
  } catch (err) {
    logJson("warn", "fronts unavailable", { error: err instanceof Error ? err.message : "unknown" });
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
} // prettier-ignore
