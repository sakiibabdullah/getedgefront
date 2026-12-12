import { logJson } from "@/lib/deploy";
import { internalGet } from "@/lib/premium/server";
import { STATION_ID, WATCHLIST_MAX } from "@/lib/watchlist/rules";
import { addStation, listIds } from "@/lib/watchlist/store";

import { reply, watchUser } from "./http";

/**
 * v4 Part A (Premium): the user's watchlist.
 * GET: the stations in order with each card's values (the internal API builds them from the
 * station page's own services); `?only=ids` just the list (the station page's star button). POST {station_id}: add a station; 409 if already listed, 422 at
 * the limit of 12, 400 for an id we don't cover.
 */
export async function GET(req: Request) {
  const u = await watchUser("watchlist");
  if ("refused" in u) return u.refused;
  const ids = await listIds(u.userId);
  // the station page's star button only needs the list
  if (new URL(req.url).searchParams.get("only") === "ids") return reply({ max: WATCHLIST_MAX, ids });
  if (!ids.length) return reply({ max: WATCHLIST_MAX, ids, cards: [], generated_at: new Date().toISOString() });
  try {
    const body = await internalGet<{ generated_at: string; cards: unknown[] }>(`/watchlist?ids=${ids.join(",")}`);
    return reply({ max: WATCHLIST_MAX, ids, ...body });
  } catch (err) {
    logJson("warn", "watchlist cards unavailable", { error: err instanceof Error ? err.message : "unknown" });
    return reply({ error: "upstream_unavailable", max: WATCHLIST_MAX, ids }, 502);
  }
} // prettier-ignore

export async function POST(req: Request) {
  const u = await watchUser("watchlist-add", req);
  if ("refused" in u) return u.refused;
  const body = (await req.json().catch(() => null)) as { station_id?: unknown } | null;
  const sid = typeof body?.station_id === "string" ? body.station_id.toUpperCase() : "";
  if (!STATION_ID.test(sid)) return reply({ error: "bad_request" }, 400);
  const res = await addStation(u.userId, sid);
  if (res === "unknown") return reply({ error: "unknown_station" }, 400);
  if (res === "duplicate") return reply({ error: "already_listed" }, 409);
  if (res === "full") return reply({ error: "watchlist_full", max: WATCHLIST_MAX }, 422);
  return reply({ ids: await listIds(u.userId), max: WATCHLIST_MAX }, 201);
} // prettier-ignore
