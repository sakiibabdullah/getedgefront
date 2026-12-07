import { CLOUDS_SOURCE, CLOUDS_WMS } from "@/lib/clouds";
import { logJson } from "@/lib/deploy";
import { premiumGate } from "@/lib/premium/server";
import { wmsTimes } from "@/lib/radar-server";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 16 (Premium): the newest GOES infrared time for the live map's clouds layer. */
export async function GET() {
  const refused = await premiumGate("map-clouds");
  if (refused) return refused;
  const now = Date.now();
  try {
    const times = (await wmsTimes(CLOUDS_WMS, now)).filter((t) => t <= now && t >= now - 3 * 3600_000);
    const newest = times.at(-1);
    if (newest === undefined) throw new Error("no recent satellite time");
    return Response.json({ time: new Date(newest).toISOString(), source: CLOUDS_SOURCE }, { headers: NO_STORE });
  } catch (err) {
    logJson("warn", "satellite times unavailable", { error: err instanceof Error ? err.message : "unknown" });
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
} // prettier-ignore
