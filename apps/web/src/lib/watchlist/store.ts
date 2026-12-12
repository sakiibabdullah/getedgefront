import "server-only";

import { randomUUID } from "node:crypto";

import { billingDb } from "@/lib/billing/db";

import { isAllowed, sameStations, WATCHLIST_MAX } from "./rules";

/**
 * v4 Part A: a user's watchlist rows (watch.watchlist_items, migration 0021). Every rule is
 * checked here, on the server: allowed station, one row per station, at most WATCHLIST_MAX.
 */
export async function listIds(userId: string): Promise<string[]> {
  const rows = await billingDb()
    .watch.selectFrom("watchlist_items")
    .select(["station_id", "position"])
    .where("user_id", "=", userId)
    .orderBy("position")
    .orderBy("created_at")
    .execute();
  return rows.map((r) => r.station_id);
}

export type AddResult = "added" | "unknown" | "duplicate" | "full";

export async function addStation(userId: string, stationId: string): Promise<AddResult> {
  if (!isAllowed(stationId)) return "unknown";
  const { watch } = billingDb();
  return watch.transaction().execute(async (trx) => {
    const rows = await trx.selectFrom("watchlist_items").select(["station_id", "position"]).where("user_id", "=", userId).execute();
    if (rows.some((r) => r.station_id === stationId)) return "duplicate";
    if (rows.length >= WATCHLIST_MAX) return "full";
    const position = rows.reduce((m, r) => Math.max(m, r.position + 1), 0);
    await trx
      .insertInto("watchlist_items")
      .values({ id: randomUUID(), user_id: userId, station_id: stationId, position, created_at: new Date().toISOString() })
      .execute();
    return "added";
  }); // prettier-ignore
}

export async function removeStation(userId: string, stationId: string): Promise<boolean> {
  const res = await billingDb()
    .watch.deleteFrom("watchlist_items")
    .where("user_id", "=", userId)
    .where("station_id", "=", stationId)
    .executeTakeFirst();
  return Number(res.numDeletedRows) > 0;
}

/** The full new order; refused unless it lists exactly the stations already on the list. */
export async function reorder(userId: string, ids: string[]): Promise<boolean> {
  const { watch } = billingDb();
  return watch.transaction().execute(async (trx) => {
    const current = (await trx.selectFrom("watchlist_items").select("station_id").where("user_id", "=", userId).execute()).map((r) => r.station_id); // prettier-ignore
    if (!sameStations(current, ids)) return false;
    for (const [i, id] of ids.entries()) {
      await trx.updateTable("watchlist_items").set({ position: i }).where("user_id", "=", userId).where("station_id", "=", id).execute(); // prettier-ignore
    }
    return true;
  });
}
