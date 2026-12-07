import "server-only";

import { sql } from "kysely";

import { billingDb, toDate } from "@/lib/billing/db";

/** Pro + API persistence (schema `pro`, migration 0020). Days are UTC "YYYY-MM-DD" strings. */

export interface ApiKeyRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
}

const row = (r: {
  id: string;
  name: string;
  prefix: string;
  created_at: string | Date;
  last_used_at: string | Date | null;
  revoked_at: string | Date | null;
}): ApiKeyRow => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  createdAt: toDate(r.created_at)!,
  lastUsedAt: toDate(r.last_used_at),
  revokedAt: toDate(r.revoked_at),
});

const pro = () => billingDb().pro;

export async function listKeys(userId: string): Promise<ApiKeyRow[]> {
  const rows = await pro()
    .selectFrom("api_keys")
    .select(["id", "name", "prefix", "created_at", "last_used_at", "revoked_at"])
    .where("user_id", "=", userId)
    .orderBy("created_at", "desc")
    .execute();
  return rows.map(row);
}

export async function insertKey(k: {
  id: string;
  userId: string;
  name: string;
  prefix: string;
  secretHash: string;
  now: Date;
}): Promise<void> {
  await pro()
    .insertInto("api_keys")
    .values({
      id: k.id,
      user_id: k.userId,
      name: k.name,
      prefix: k.prefix,
      secret_hash: k.secretHash,
      created_at: k.now.toISOString(),
      last_used_at: null,
      revoked_at: null,
    })
    .execute();
}

/** True if the key was this user's and still active. */
export async function revokeKey(userId: string, id: string, now: Date): Promise<boolean> {
  const r = await pro()
    .updateTable("api_keys")
    .set({ revoked_at: now.toISOString() })
    .where("id", "=", id)
    .where("user_id", "=", userId)
    .where("revoked_at", "is", null)
    .returning("id")
    .executeTakeFirst();
  return r !== undefined;
}

export async function activeKeyByHash(
  secretHash: string,
): Promise<{ id: string; userId: string } | null> {
  const r = await pro()
    .selectFrom("api_keys")
    .select(["id", "user_id"])
    .where("secret_hash", "=", secretHash)
    .where("revoked_at", "is", null)
    .executeTakeFirst();
  return r ? { id: r.id, userId: r.user_id } : null;
}

/** Requests the account made since `fromDay` (inclusive), all keys. */
export async function requestsSince(userId: string, fromDay: string): Promise<number> {
  const r = await pro()
    .selectFrom("api_usage")
    .select((eb) => eb.fn.sum<number | string | null>("requests").as("n"))
    .where("user_id", "=", userId)
    .where("day", ">=", fromDay)
    .executeTakeFirst();
  return Number(r?.n ?? 0);
}

/** Per key per day since `fromDay`, for the account page. */
export async function dailyUsage(
  userId: string,
  fromDay: string,
): Promise<{ keyId: string; day: string; requests: number }[]> {
  const rows = await pro()
    .selectFrom("api_usage")
    .select(["key_id", "day", "requests"])
    .where("user_id", "=", userId)
    .where("day", ">=", fromDay)
    .orderBy("day")
    .execute();
  return rows.map((r) => ({ keyId: r.key_id, day: r.day, requests: Number(r.requests) }));
}

// The existing row is named by its table name (not "requests" alone, which Postgres finds
// ambiguous next to EXCLUDED); raw, so Kysely doesn't add the schema to it.
const PLUS_ONE_REQUEST = sql<number>`${sql.raw("api_usage.requests")} + 1`;
const PLUS_ONE_DOWNLOAD = sql<number>`${sql.raw("csv_downloads.downloads")} + 1`;

export async function countRequest(keyId: string, userId: string, now: Date): Promise<void> {
  const day = now.toISOString().slice(0, 10);
  await pro()
    .insertInto("api_usage")
    .values({ key_id: keyId, day, user_id: userId, requests: 1 })
    .onConflict((oc) => oc.columns(["key_id", "day"]).doUpdateSet({ requests: PLUS_ONE_REQUEST }))
    .execute();
  await pro()
    .updateTable("api_keys")
    .set({ last_used_at: now.toISOString() })
    .where("id", "=", keyId)
    .execute();
}

export async function csvDownloadsOn(userId: string, day: string): Promise<number> {
  const r = await pro()
    .selectFrom("csv_downloads")
    .select("downloads")
    .where("user_id", "=", userId)
    .where("day", "=", day)
    .executeTakeFirst();
  return Number(r?.downloads ?? 0);
}

/** Counts one download and returns the day's new total. */
export async function countCsvDownload(userId: string, day: string): Promise<number> {
  const r = await pro()
    .insertInto("csv_downloads")
    .values({ user_id: userId, day, downloads: 1 })
    .onConflict((oc) =>
      oc.columns(["user_id", "day"]).doUpdateSet({ downloads: PLUS_ONE_DOWNLOAD }),
    )
    .returning("downloads")
    .executeTakeFirstOrThrow();
  return Number(r.downloads);
}
