import { STATION_ID, WATCHLIST_MAX } from "@/lib/watchlist/rules";
import { listIds, removeStation } from "@/lib/watchlist/store";

import { reply, watchUser } from "../http";

/** v4 Part A (Premium): remove a station from the user's watchlist (404 if it isn't on it). */
export async function DELETE(req: Request, ctx: RouteContext<"/api/premium/watchlist/[station]">) {
  const u = await watchUser("watchlist-remove", req);
  if ("refused" in u) return u.refused;
  const sid = (await ctx.params).station.toUpperCase();
  if (!STATION_ID.test(sid)) return reply({ error: "bad_request" }, 400);
  if (!(await removeStation(u.userId, sid))) return reply({ error: "not_listed" }, 404);
  return reply({ ids: await listIds(u.userId), max: WATCHLIST_MAX });
} // prettier-ignore
