import { json, netflixRoute } from "@/lib/netflix/route";
import { netflix } from "@/lib/netflix/server";

/** One title: days in the Top 10, days at #1, best rank, daily history (oldest first). */
export async function GET(
  _req: Request,
  ctx: RouteContext<"/api/premium/services/netflix/title/[id]">,
) {
  const { id } = await ctx.params;
  const n = /^[1-9]\d{0,8}$/.test(id) ? Number(id) : 0;
  if (!n) return json({ error: "bad request" }, 400);
  return netflixRoute("netflix-title", async () => json(await netflix().title(n)));
}
