import { getViewer } from "@/lib/auth/viewer";
import { fromOurSite, json } from "@/lib/billing/http";
import { proApiEnabled } from "@/lib/pro/flag";
import { revokeKey } from "@/lib/pro/store";

/** Revokes one of the account's API keys at once (v3 Phase 17 part 2). Works on any plan. */
export async function DELETE(req: Request, ctx: RouteContext<"/api/account/api-keys/[id]">) {
  if (!proApiEnabled()) return new Response(null, { status: 404 }); // parked (PRO_API_ENABLED)
  if (!fromOurSite(req)) return json({ code: "bad_origin" }, 403);
  const v = await getViewer();
  if (!v.user) return json({ code: "signed_out" }, 401);
  const { id } = await ctx.params;
  const done = await revokeKey(v.user.id, id, new Date());
  return done ? json({ revoked: true }) : json({ code: "not_found" }, 404);
}
