import registry from "@/generated/stations.json";
import { CLOUDS_WMS } from "@/lib/clouds";
import type { GlanceResponse } from "@/lib/glance";
import { monthTotal } from "@/lib/precip";
import type { NbmRangesResponse, NearbyResponse, PrecipResponse } from "@/lib/premium/types";
import { internalGet, premiumGate } from "@/lib/premium/server";
import { wmsTimes } from "@/lib/radar-server";
import { fetchOf } from "@/lib/sea-breeze";
import { seaBreezeFor } from "@/lib/sea-breeze-server";
import { isCoastal } from "@/lib/station-tabs";

const KNOWN = new Set(registry.stations.map((s) => s.id));
const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Cookie" };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; // prettier-ignore

/**
 * The Overview's "At a glance" tiles (Premium; owner 2026-12-09): one value per tab from the same
 * sources as the tabs themselves, in one request. A part whose source fails is null (the tile says
 * so); nothing is filled in.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/premium/stations/[id]/glance">) {
  const { id } = await ctx.params;
  const sid = id.toUpperCase();
  if (!KNOWN.has(sid)) return Response.json({ error: "bad request" }, { status: 400, headers: NO_STORE });
  const refused = await premiumGate("glance");
  if (refused) return refused;
  const now = Date.now();
  const [nearby, ranges, precip, sky] = await Promise.allSettled([
    internalGet<NearbyResponse>(`/stations/${sid}/nearby`),
    internalGet<NbmRangesResponse>(`/stations/${sid}/forecast/ranges`),
    internalGet<PrecipResponse>(`/stations/${sid}/precip`),
    skyPart(sid, now),
  ]);
  const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
  const body: GlanceResponse = {
    station_id: sid,
    nearby: nearbyPart(ok(nearby)),
    forecast: forecastPart(ok(ranges)),
    rain: rainPart(ok(precip)),
    sky: ok(sky),
  };
  return Response.json(body, { headers: NO_STORE });
} // prettier-ignore

/** The first neighbour in the tab's order (upwind first) with a recent reading. */
function nearbyPart(d: NearbyResponse | null): GlanceResponse["nearby"] {
  if (!d) return null;
  const others = d.stations.filter((s) => !s.is_settlement);
  const top = others.find((s) => s.latest && !s.no_recent_reading);
  if (!top) return { top: null, count: others.length, basis: d.order.basis };
  return {
    top: { station_id: top.station_id, name: top.name, upwind: top.upwind, km: top.distance_km, compass: top.compass, temp_f: top.latest!.temp.f_rounded, observed_at: top.latest!.observed_at, source: top.latest!.source, change_f: top.change_30?.f_rounded ?? null, change_minutes: top.change_30?.minutes ?? null }, // prettier-ignore
    count: others.length,
    basis: d.order.basis,
  };
}

/** The most likely 2 °F range of the first daytime high NBM has (today, else tomorrow). */
function forecastPart(d: NbmRangesResponse | null): GlanceResponse["forecast"] {
  const day = d?.days.find((x) => x.kind === "high");
  if (!d || !day || !day.chances.length) return null;
  const best = day.chances.reduce((a, b) => (b.percent > a.percent ? b : a));
  return { lo: best.lo, hi: best.hi, percent: best.percent, date: day.date, today: day.date === d.days[0]?.date, cycle_time: day.cycle_time }; // prettier-ignore
}

function rainPart(d: PrecipResponse | null): GlanceResponse["rain"] {
  if (!d) return null;
  return {
    today: d.today_metar.amount.shown,
    last_at: d.today_metar.last_at,
    month: monthTotal(d),
    month_name: MONTHS[Number(d.climate_date.slice(5, 7)) - 1]!,
    normal_to_date: d.normal?.to_date_in ?? null,
  };
}

/** Coastal: the sea-breeze wind and the sea temperature; inland: the newest satellite picture. */
async function skyPart(sid: string, now: number): Promise<GlanceResponse["sky"]> {
  if (isCoastal(sid)) {
    const sb = await seaBreezeFor(sid, now);
    if (!sb) return null;
    return {
      kind: "coastal",
      water: sb.kind,
      wind: sb.now ? { dir: sb.now.dir, kt: sb.now.kt, time: sb.now.time, fetch: fetchOf(sb.now.share), share: sb.now.share } : null, // prettier-ignore
      sea_f: sb.water.sea_f,
      sea_at: sb.water.sea_at,
      water_station: sb.water.name.replace(/^\d+\s+-\s+/, ""),
    };
  }
  const times = await wmsTimes(CLOUDS_WMS, now);
  const latest = times.filter((t) => t <= now).at(-1);
  return { kind: "inland", latest_frame: latest ? new Date(latest).toISOString() : null };
}
