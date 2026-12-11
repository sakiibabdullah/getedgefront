import sea from "@/generated/sea-breeze.json";
import { premiumGate } from "@/lib/premium/server";
import { seaBreezeFor } from "@/lib/sea-breeze-server";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** v3 Phase 16 (Premium): the sea-breeze panel of a coastal station. 404 for other stations. */
export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/premium/stations/[id]/sea-breeze">,
) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  if (!(sid in sea.stations)) {
    return Response.json({ error: "not_coastal" }, { status: 404, headers: NO_STORE });
  }
  const refused = await premiumGate("sea-breeze");
  if (refused) return refused;
  try {
    return Response.json(await seaBreezeFor(sid, Date.now()), { headers: NO_STORE });
  } catch {
    return Response.json({ error: "upstream_unavailable" }, { status: 502, headers: NO_STORE });
  }
}
