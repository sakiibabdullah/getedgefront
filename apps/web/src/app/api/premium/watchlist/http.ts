import "server-only";

import { getViewer } from "@/lib/auth/viewer";
import { fromOurSite } from "@/lib/billing/http";
import { premiumGate } from "@/lib/premium/server";

const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export const reply = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: NO_STORE });

/** The Premium viewer's user id, or the refusal: 403 for free and signed out (premiumGate), and
 * for writes, 403 when the request doesn't come from our own pages. */
export async function watchUser(route: string, req?: Request): Promise<{ userId: string } | { refused: Response }> {
  if (req && !fromOurSite(req)) return { refused: reply({ error: "bad_origin" }, 403) };
  const refused = await premiumGate(route);
  if (refused) return { refused };
  const v = await getViewer();
  if (!v.user) return { refused: reply({ error: "premium_required" }, 403) };
  return { userId: v.user.id };
} // prettier-ignore
