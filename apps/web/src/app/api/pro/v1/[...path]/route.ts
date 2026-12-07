import { apiInternalUrl } from "@/lib/api";
import { logJson } from "@/lib/deploy";
import { proApiEnabled } from "@/lib/pro/flag";
import { apiError, PRO_HEADERS, proApiGate } from "@/lib/pro/gate";
import { API_PER_MONTH } from "@/lib/pro/limits";
import { envelope, resolve } from "@/lib/pro/routes";

/**
 * The Pro + API (v3 Phase 17 part 2): GET https://getedgefront.com/api/pro/v1/… with
 * `Authorization: Bearer efk_…`. Read-only JSON; every response names its sources. See
 * lib/pro/routes.ts for the endpoints and lib/pro/gate.ts for keys and limits.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/pro/v1/[...path]">) {
  if (!proApiEnabled()) return new Response(null, { status: 404 }); // parked (PRO_API_ENABLED)
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const route = resolve(path, url.searchParams);
  const name = route.ok ? route.endpoint.pattern : "unknown";
  const gate = await proApiGate(req, name);
  if (!gate.ok) return gate.response;
  if (!route.ok) return apiError(route.status, route.error);

  const prefix = route.base === "internal" ? "/api/v1/internal" : "/api/v1";
  let res: Response;
  try {
    res = await fetch(`${apiInternalUrl()}${prefix}${route.upstreamUrl}`, {
      cache: "no-store",
      headers:
        route.base === "internal"
          ? { "X-Internal-Token": process.env.INTERNAL_API_TOKEN ?? "" }
          : {},
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return apiError(502, "upstream_unavailable");
  }
  if (!res.ok) {
    if (res.status === 403) logJson("error", "internal API refused the token", { route: name });
    return apiError(
      res.status === 404 ? 404 : 502,
      res.status === 404 ? "not_found" : "upstream_unavailable",
    );
  }
  const body = envelope(route.endpoint, await res.json());
  return Response.json(body, {
    headers: {
      ...PRO_HEADERS,
      "X-Monthly-Limit": String(API_PER_MONTH),
      "X-Monthly-Remaining": String(Math.max(0, API_PER_MONTH - gate.monthUsed)),
    },
  });
}
