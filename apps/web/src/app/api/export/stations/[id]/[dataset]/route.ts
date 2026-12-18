import { apiInternalUrl } from "@/lib/api";
import { getViewer } from "@/lib/auth/viewer";
import { BRAND_SLUG } from "@/lib/brand";
import { logJson } from "@/lib/deploy";
import { DATASETS, toCsv } from "@/lib/pro/csv";
import { CSV_PER_DAY, secondsToNextDay, utcDay } from "@/lib/pro/limits";
import { resolve } from "@/lib/pro/routes";
import { countCsvDownload, csvDownloadsOn } from "@/lib/pro/store";

const NO_STORE = { "Cache-Control": "private, no-store" };
const err = (status: number, error: string, extra: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { ...NO_STORE, ...extra } });

/**
 * CSV downloads (v3 Phase 17 part 2): /api/export/stations/KDFW/metars (also five-minute,
 * daily-summaries, climate), with the same query parameters as the Pro + API. Signed-in Premium
 * and Pro + API accounts only (Free: 403), at most 50 a day per account (UTC; then 429).
 */
export async function GET(req: Request, ctx: RouteContext<"/api/export/stations/[id]/[dataset]">) {
  const { id, dataset: name } = await ctx.params;
  const v = await getViewer();
  if (!v.user || v.tier !== "premium") return err(403, "premium_required");
  const dataset = DATASETS[name];
  if (!dataset) return err(404, "not_found");
  // Defaults for a download: the longest window (7 days / 90 days).
  const query = new URL(req.url).searchParams;
  if (!query.has("hours")) query.set("hours", "168");
  if (!query.has("days")) query.set("days", "90");
  const route = resolve(dataset.pattern.replace(":id", id).split("/"), query);
  if (!route.ok) return err(route.status, route.error);

  const now = new Date();
  const day = utcDay(now);
  if ((await csvDownloadsOn(v.user.id, day)) >= CSV_PER_DAY) {
    return err(429, "daily_download_limit", { "Retry-After": String(secondsToNextDay(now)) });
  }
  const prefix = route.base === "internal" ? "/api/v1/internal" : "/api/v1";
  let data: Record<string, unknown>;
  try {
    const res = await fetch(`${apiInternalUrl()}${prefix}${route.upstreamUrl}`, {
      cache: "no-store",
      headers: route.base === "internal" ? { "X-Internal-Token": process.env.INTERNAL_API_TOKEN ?? "" } : {},
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return err(res.status === 404 ? 404 : 502, res.status === 404 ? "not_found" : "upstream_unavailable");
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    return err(502, "upstream_unavailable");
  }
  const sid = id.toUpperCase();
  const csv = toCsv(dataset, data, { stationId: sid, params: new URLSearchParams(route.upstreamUrl.split("?")[1] ?? ""), generatedAt: now });
  const used = await countCsvDownload(v.user.id, day);
  logJson("info", "csv download", { dataset: name });
  return new Response(csv, {
    headers: {
      ...NO_STORE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${BRAND_SLUG}-${sid}-${name}-${day}.csv"`,
      "X-Downloads-Remaining": String(Math.max(0, CSV_PER_DAY - used)),
    },
  });
} // prettier-ignore
