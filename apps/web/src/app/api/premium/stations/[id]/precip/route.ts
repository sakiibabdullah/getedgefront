import registry from "@/generated/stations.json";
import { premiumProxy } from "@/lib/premium/server";

const KNOWN = new Set(registry.stations.map((s) => s.id));

/** Rain and snow today and month to date (Premium only; v3 Phase 15, the station page). */
export async function GET(_req: Request, ctx: RouteContext<"/api/premium/stations/[id]/precip">) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  if (!KNOWN.has(sid)) {
    return Response.json(
      { error: "bad request" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return premiumProxy("precip", `/stations/${sid}/precip`);
}
