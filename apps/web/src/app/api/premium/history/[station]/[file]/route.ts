import registry from "@/generated/stations.json";
import { BRAND_SLUG } from "@/lib/brand";
import { logJson } from "@/lib/deploy";
import { toDayCsv } from "@/lib/history";
import type { HistoryResponse } from "@/lib/premium/types";
import { internalGet, premiumGate } from "@/lib/premium/server";

const KNOWN = new Set(registry.stations.map((s) => s.id));
const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const FILE = /^(\d{4}-\d{2}-\d{2})\.csv$/;

/**
 * v4 Part C: one climate day as CSV, /api/premium/history/KDFW/2026-12-08.csv (Premium): every
 * METAR/SPECI and 5-minute reading of the day, oldest first, with its source and raw text.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/premium/history/[station]/[file]">) {
  const { station, file } = await ctx.params;
  const sid = station.toUpperCase();
  const date = FILE.exec(file)?.[1];
  if (!KNOWN.has(sid) || !date) return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  const refused = await premiumGate("history-csv");
  if (refused) return refused;
  let day: HistoryResponse;
  try {
    day = await internalGet<HistoryResponse>(`/stations/${sid}/history?date=${date}`);
  } catch (err) {
    const bad = err instanceof Error && / 422 /.test(err.message);
    return Response.json({ error: bad ? "bad request" : "upstream unavailable" }, { status: bad ? 400 : 502, headers: NO_STORE });
  }
  logJson("info", "history csv", { station: sid });
  return new Response(toDayCsv(day), {
    headers: {
      ...NO_STORE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${BRAND_SLUG}-${sid}-${date}.csv"`,
    },
  });
} // prettier-ignore
