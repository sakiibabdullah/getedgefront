import registry from "@/generated/stations.json";
import { DATE_RE } from "@/lib/history";
import { proxyGet } from "@/lib/proxy";

const KNOWN = new Set(registry.stations.map((s) => s.id));

/** v4 Part C, free: the official CLI high and low of one climate day. ?date=YYYY-MM-DD */
export async function GET(req: Request, ctx: RouteContext<"/api/stations/[id]/history-free">) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  const date = new URL(req.url).searchParams.get("date") ?? "";
  if (!KNOWN.has(sid) || !DATE_RE.test(date)) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  return proxyGet(`/stations/${sid}/history-free?date=${date}`);
}
