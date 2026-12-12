import { STATION_ID, WATCHLIST_MAX } from "@/lib/watchlist/rules";
import { listIds, reorder } from "@/lib/watchlist/store";

import { reply, watchUser } from "../http";

/** v4 Part A (Premium): the full new order {ids: [...]}; refused unless it lists exactly the
 * stations already on the watchlist. */
export async function PATCH(req: Request) {
  const u = await watchUser("watchlist-order", req);
  if ("refused" in u) return u.refused;
  const body = (await req.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.map((x) => String(x).toUpperCase()) : null;
  if (!ids || ids.length > WATCHLIST_MAX || !ids.every((x) => STATION_ID.test(x))) return reply({ error: "bad_request" }, 400);
  if (!(await reorder(u.userId, ids))) return reply({ error: "not_the_same_stations" }, 400);
  return reply({ ids: await listIds(u.userId), max: WATCHLIST_MAX });
} // prettier-ignore
