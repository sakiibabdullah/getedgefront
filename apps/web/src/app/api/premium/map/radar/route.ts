import { logJson } from "@/lib/deploy";
import { premiumGate } from "@/lib/premium/server";
import { RADAR_SOURCE } from "@/lib/radar";
import { radarTimes } from "@/lib/radar-server";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 15 (Premium): the newest radar time for the live map's radar layer. */
export async function GET() {
  const refused = await premiumGate("map-radar");
  if (refused) return refused;
  const now = Date.now();
  try {
    const times = (await radarTimes(now)).filter((t) => t <= now && t >= now - 3 * 3600_000);
    const newest = times.at(-1);
    if (newest === undefined) throw new Error("no recent radar time");
    return Response.json({ time: new Date(newest).toISOString(), source: RADAR_SOURCE }, { headers: NO_STORE });
  } catch (err) {
    logJson("warn", "radar times unavailable", { error: err instanceof Error ? err.message : "unknown" });
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
} // prettier-ignore
