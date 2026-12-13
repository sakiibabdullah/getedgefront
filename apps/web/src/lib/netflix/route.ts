import "server-only";

import { premiumGate } from "@/lib/premium/server";

import { NfUnavailable } from "./client";
import { netflix } from "./server";
import { DATE_RE } from "./types";
import { etDate } from "./week";

export const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: NO_STORE });

/** A real calendar date, not after today in ET. */
export function validDate(s: string | null): s is string {
  if (!s || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return (
    !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s <= etDate(Date.now())
  );
}

/** Premium only (403 otherwise), then the handler; netflix-web failing gives 503 with the last
 * successful capture time from /healthz (when reachable), never a crash. */
export async function netflixRoute(name: string, run: () => Promise<Response>): Promise<Response> {
  const refused = await premiumGate(name);
  if (refused) return refused;
  try {
    return await run();
  } catch (e) {
    if (!(e instanceof NfUnavailable)) throw e;
    if (e.reason === "not_found") return json({ error: "not_captured" }, 404);
    const h = await netflix().health();
    return json({ error: "netflix_unavailable", last_successful_run_at: h?.last_successful_run_at ?? null }, 503);
  }
} // prettier-ignore
