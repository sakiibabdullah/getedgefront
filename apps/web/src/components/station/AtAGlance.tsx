"use client";

/**
 * Overview "At a glance" (owner 2026-12-09, design StationTabs.dc.html): four tiles linking to the
 * Premium tabs, each with one live value from the same source as its tab, from one request
 * (/api/premium/stations/{id}/glance). Free and signed-out visitors get the "Premium adds more
 * tabs" box instead, and no request to /api/premium/*.
 */
import Link from "next/link";

import { compass } from "@/lib/buoys";
import { type GlanceResponse, inchesText, rangeText } from "@/lib/glance";
import { usePremiumData, usePremiumTier } from "@/lib/premium/client";
import { isCoastal, isLake, tab, tabHref } from "@/lib/station-tabs";
import { formatLocalTime, formatZulu } from "@/lib/time";

import { TrialButton } from "../billing/TrialButton";
import { Skeleton } from "../states";

export function AtAGlance({ stationId, tz }: { stationId: string; tz: string }) {
  const { pending, premium } = usePremiumTier();
  const res = usePremiumData<GlanceResponse>(`/api/premium/stations/${stationId}/glance`, premium);
  if (pending) return <Skeleton className="h-[150px]" label="Loading" />;
  if (!premium || res.status === "forbidden") return <Upsell sid={stationId} />;
  return (
    <section aria-labelledby="h-glance" className="flex flex-col gap-2.5" data-testid="at-a-glance">
      <h2 id="h-glance" className="font-display text-[18px] font-semibold">At a glance</h2>
      {!res.data && res.status !== "error" ? (
        <Skeleton className="h-[150px]" label="Loading at a glance" />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
          <NearbyTile sid={stationId} d={res.data} tz={tz} />
          <ForecastTile sid={stationId} d={res.data} />
          <RainTile sid={stationId} d={res.data} tz={tz} />
          <SkyTile sid={stationId} d={res.data} tz={tz} />
        </div>
      )}
    </section>
  ); // prettier-ignore
}

function Tile({ href, label, value, sub, testId }: { href: string; label: string; value: string; sub: string; testId: string }) {
  return (
    <Link href={href} data-testid={testId} className="flex flex-col gap-1.5 rounded-[14px] border border-border bg-surface px-[18px] py-4 text-ink no-underline hover:border-brand focus-visible:border-brand">
      <span className="flex items-center justify-between">
        <span className="text-[11px] font-semibold tracking-[.06em] text-muted uppercase">{label}</span>
        <span className="rounded-full bg-[#FFF1E2] px-1.5 py-0.5 text-[10px] font-semibold tracking-[.04em] text-[#8A4100]">PREMIUM</span>
      </span>
      <span className="font-display text-[22px] font-semibold">{value}</span>
      <span className="text-[12.5px] text-muted">{sub}</span>
      <span className="mt-auto text-[13px] font-semibold text-brand">Open →</span>
    </Link>
  );
} // prettier-ignore

const UNAVAILABLE = "Unavailable right now";

function NearbyTile({ sid, d, tz }: { sid: string; d: GlanceResponse | null; tz: string }) {
  const n = d?.nearby;
  const t = n?.top;
  const change = t?.change_f == null ? "" : ` · ${t.change_f > 0 ? "+" : t.change_f < 0 ? "−" : "±"}${Math.abs(t.change_f)}°`;
  return (
    <Tile testId="glance-nearby" href={tabHref(sid, "nearby")} label="Nearby"
      value={!n ? "—" : t ? `${t.station_id} ${t.temp_f}°${change}` : "No recent readings"}
      sub={!n ? UNAVAILABLE : t ? `${t.upwind ? "Upwind" : n.basis === "wind" ? "Nearest with a reading" : "No upwind order (calm or variable wind)"} · ${Math.round(t.km)} km ${t.compass ?? ""} · ${formatLocalTime(t.observed_at, tz)}${t.change_minutes ? ` · change over ${t.change_minutes} min` : ""}` : `${n.count} stations within 50 km`} />
  );
} // prettier-ignore

function ForecastTile({ sid, d }: { sid: string; d: GlanceResponse | null }) {
  const f = d?.forecast;
  return (
    <Tile testId="glance-forecast" href={tabHref(sid, "forecasts")} label="Forecasts"
      value={f ? `${rangeText(f.lo, f.hi)} · ${f.percent}%` : "—"}
      sub={f ? `Most likely NBM range for ${f.today ? "today's" : "tomorrow's"} daytime high · NBM ${formatZulu(f.cycle_time)}` : d ? "No NBM ranges yet" : UNAVAILABLE} />
  );
} // prettier-ignore

function RainTile({ sid, d, tz }: { sid: string; d: GlanceResponse | null; tz: string }) {
  const r = d?.rain;
  return (
    <Tile testId="glance-rain" href={tabHref(sid, "rain")} label="Rain & snow"
      value={r ? `${inchesText(r.today)} today` : "—"}
      sub={r ? `${r.month_name} ${r.month ?? "to date: waiting for the CLI"}${r.normal_to_date != null ? ` · normal ${r.normal_to_date.toFixed(2)} in` : ""} · hourly METARs${r.last_at ? ` to ${formatLocalTime(r.last_at, tz)}` : ""}` : UNAVAILABLE} />
  );
} // prettier-ignore

function SkyTile({ sid, d, tz }: { sid: string; d: GlanceResponse | null; tz: string }) {
  const s = d?.sky;
  const label = tab(sid, "satellite").label;
  if (!s) return <Tile testId="glance-sky" href={tabHref(sid, "satellite")} label={label} value="—" sub={UNAVAILABLE} />;
  if (s.kind === "inland") {
    return (
      <Tile testId="glance-sky" href={tabHref(sid, "satellite")} label={label}
        value={s.latest_frame ? `Satellite ${formatLocalTime(s.latest_frame, tz)}` : "—"}
        sub="Newest GOES picture · NOAA nowCOAST" />
    );
  }
  const w = s.wind;
  const water = s.water === "lake" ? "lake" : "sea";
  const windText = !w || w.kt === null ? "—" : w.kt === 0 ? "Calm" : w.dir === null ? `Variable ${w.kt} kt` : `${compass(w.dir)} ${w.kt} kt`;
  const from = w?.fetch === "water" ? "off the water" : w?.fetch === "partly" ? "partly over water" : w?.fetch === "land" ? "from land" : "";
  return (
    <Tile testId="glance-sky" href={tabHref(sid, "satellite")} label={label}
      value={`Wind ${windText}${from ? ` · ${from}` : ""}`}
      sub={`${water === "lake" ? "Lake" : "Sea"} ${s.sea_f !== null ? `${s.sea_f}°F` : "—"} · ${s.water_station}${s.sea_at ? ` · ${formatLocalTime(s.sea_at, tz)}` : ""}`} />
  );
} // prettier-ignore

function Upsell({ sid }: { sid: string }) {
  return (
    <section aria-labelledby="h-upsell" data-testid="premium-tabs-upsell" className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-[#F0D9BF] bg-[#FFF8F0] px-[22px] py-[18px]">
      <div className="flex flex-col gap-1">
        <h2 id="h-upsell" className="font-display text-[17px] font-semibold">Premium adds 6 more tabs for this station</h2>
        <span className="text-[13.5px] text-muted">5-minute data, nearby stations upwind first, NBM forecast ranges, model accuracy, climate charts, rain tracker and radar, satellite{isCoastal(sid) ? (isLake(sid) ? " and lake breeze" : " and sea breeze") : ""}, and any past day replayed.</span>
      </div>
      <TrialButton />
    </section>
  ); // prettier-ignore
}
