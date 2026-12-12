import registry from "@/generated/stations.json";
import { premiumProxy } from "@/lib/premium/server";

const KNOWN = new Set(registry.stations.map((s) => s.id));

/** v4 Part B: sky now, the climate day hour by hour (METAR, NBM) and the usual-high band (Premium). */
export async function GET(_req: Request, ctx: RouteContext<"/api/premium/stations/[id]/sky">) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  if (!KNOWN.has(sid)) {
    return Response.json(
      { error: "bad request" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return premiumProxy("sky", `/stations/${sid}/sky`);
}
