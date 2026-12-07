import "server-only";

import { createHash } from "node:crypto";

import { logJson } from "@/lib/deploy";
import { accountLimit } from "@/lib/premium/server";

import { hashKey, keyFromRequest } from "./keys";
import { API_PER_MINUTE, API_PER_MONTH, monthStart, secondsToNextMonth } from "./limits";
import { planForUser } from "./plan";
import { activeKeyByHash, countRequest, requestsSince } from "./store";

/**
 * Every Pro + API request (v3 Phase 17 part 2), in this order:
 * 1. `Authorization: Bearer efk_…` → an active key (401 otherwise);
 * 2. its account is on Pro + API now (403 otherwise: a key stops working when the plan ends);
 * 3. 60 requests a minute per account, then 50,000 a calendar month (UTC): 429 + Retry-After;
 * 4. the request is counted for its key and day.
 * Logs carry a short non-reversible account reference, never a key, email or id.
 */
export const PRO_HEADERS = { "Cache-Control": "private, no-store" };

const ref = (id: string) => createHash("sha256").update(`proapi:${id}`).digest("hex").slice(0, 12);

export function apiError(status: number, error: string, extra: Record<string, string> = {}) {
  return Response.json({ error }, { status, headers: { ...PRO_HEADERS, ...extra } });
}

export type GateResult =
  | { ok: true; userId: string; keyId: string; monthUsed: number }
  | { ok: false; response: Response };

export async function proApiGate(req: Request, route: string, now = new Date()): Promise<GateResult> {
  const key = keyFromRequest(req);
  if (!key) return { ok: false, response: apiError(401, "api_key_required", { "WWW-Authenticate": "Bearer" }) };
  const found = await activeKeyByHash(hashKey(key));
  if (!found) return { ok: false, response: apiError(401, "invalid_api_key", { "WWW-Authenticate": "Bearer" }) };
  if ((await planForUser(found.userId, now)) !== "pro") {
    logJson("warn", "pro api refused", { route, reason: "not_pro", user_ref: ref(found.userId) });
    return { ok: false, response: apiError(403, "pro_plan_required") };
  }
  const minute = await accountLimit("proapi", found.userId, now.getTime(), API_PER_MINUTE);
  if (!minute.ok) {
    logJson("warn", "pro api rate limited", { route, user_ref: ref(found.userId), window: "minute" });
    return { ok: false, response: apiError(429, "rate_limited", { "Retry-After": String(minute.retryAfterS) }) };
  }
  const used = await requestsSince(found.userId, monthStart(now));
  if (used >= API_PER_MONTH) {
    logJson("warn", "pro api rate limited", { route, user_ref: ref(found.userId), window: "month" });
    return { ok: false, response: apiError(429, "monthly_limit_reached", { "Retry-After": String(secondsToNextMonth(now)) }) };
  }
  await countRequest(found.id, found.userId, now);
  return { ok: true, userId: found.userId, keyId: found.id, monthUsed: used + 1 };
} // prettier-ignore
