import { randomUUID } from "node:crypto";

import { getViewer } from "@/lib/auth/viewer";
import { fromOurSite, json } from "@/lib/billing/http";
import { proApiEnabled } from "@/lib/pro/flag";
import { generateKey, hashKey, keyPrefix } from "@/lib/pro/keys";
import {
  API_PER_MINUTE,
  API_PER_MONTH,
  CSV_PER_DAY,
  MAX_ACTIVE_KEYS,
  monthStart,
  monthsBack,
  utcDay,
} from "@/lib/pro/limits";
import { planForUser } from "@/lib/pro/plan";
import { csvDownloadsOn, dailyUsage, insertKey, listKeys, requestsSince } from "@/lib/pro/store";

/**
 * The account's API keys and usage (v3 Phase 17 part 2), for the Account page.
 * GET: keys (never the key itself), requests per key per day since the start of last month, this
 * month's total against the limit, and today's CSV downloads. Any signed-in account.
 * POST {name}: a new key, shown in this response only. Pro + API accounts, at most 3 active keys.
 */
export async function GET() {
  if (!proApiEnabled()) return new Response(null, { status: 404 }); // parked (PRO_API_ENABLED)
  const v = await getViewer();
  if (!v.user) return json({ code: "signed_out" }, 401);
  const now = new Date();
  const [plan, keys, days, month, csv] = await Promise.all([
    planForUser(v.user.id, now),
    listKeys(v.user.id),
    dailyUsage(v.user.id, monthsBack(now, 1)),
    requestsSince(v.user.id, monthStart(now)),
    csvDownloadsOn(v.user.id, utcDay(now)),
  ]);
  return json({
    plan,
    limits: { keys: MAX_ACTIVE_KEYS, per_minute: API_PER_MINUTE, per_month: API_PER_MONTH, csv_per_day: CSV_PER_DAY },
    keys: keys.map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      created_at: k.createdAt.toISOString(),
      last_used_at: k.lastUsedAt?.toISOString() ?? null,
      revoked_at: k.revokedAt?.toISOString() ?? null,
    })),
    usage: { month_start: monthStart(now), this_month: month, days: days.map((d) => ({ day: d.day, key_id: d.keyId, requests: d.requests })) },
    csv: { today: csv },
  });
} // prettier-ignore

export async function POST(req: Request) {
  if (!proApiEnabled()) return new Response(null, { status: 404 }); // parked (PRO_API_ENABLED)
  if (!fromOurSite(req)) return json({ code: "bad_origin" }, 403);
  const v = await getViewer();
  if (!v.user) return json({ code: "signed_out" }, 401);
  if (!v.user.emailVerified) return json({ code: "email_unverified" }, 403);
  const now = new Date();
  if ((await planForUser(v.user.id, now)) !== "pro") return json({ code: "pro_plan_required" }, 403);
  const body = (await req.json().catch(() => ({}))) as { name?: unknown };
  const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
  if (name.length > 40) return json({ code: "bad_request" }, 400);
  const active = (await listKeys(v.user.id)).filter((k) => !k.revokedAt);
  if (active.length >= MAX_ACTIVE_KEYS) return json({ code: "key_limit_reached" }, 409);
  const key = generateKey();
  const id = randomUUID();
  await insertKey({ id, userId: v.user.id, name: name || "API key", prefix: keyPrefix(key), secretHash: hashKey(key), now });
  return json({ id, name: name || "API key", prefix: keyPrefix(key), key, created_at: now.toISOString() }, 201);
} // prettier-ignore
