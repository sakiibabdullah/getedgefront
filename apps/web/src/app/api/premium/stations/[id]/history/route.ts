import registry from "@/generated/stations.json";
import { DATE_RE } from "@/lib/history";
import { premiumProxy } from "@/lib/premium/server";

const KNOWN = new Set(registry.stations.map((s) => s.id));

/** v4 Part C: one climate day for the History tab (Premium). ?date=YYYY-MM-DD */
export async function GET(req: Request, ctx: RouteContext<"/api/premium/stations/[id]/history">) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  const date = new URL(req.url).searchParams.get("date") ?? "";
  if (!KNOWN.has(sid) || !DATE_RE.test(date)) {
    return Response.json(
      { error: "bad request" },
      { status: 400, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  return premiumProxy("history", `/stations/${sid}/history?date=${date}`);
}
