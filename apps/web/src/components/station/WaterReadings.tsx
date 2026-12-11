"use client";

/**
 * Satellite & sea tab (Premium; owner 2026-12-11): everything the NOAA stations on the water near a
 * coastal settlement station reported, with 24 hours of sea and air temperature. One card for the
 * sea-breeze panel's water station (mostly harbour tide gauges) and one for the nearest NOAA
 * offshore buoy, which also measures waves (data/sea_breeze.json, tools/build_sea_breeze.py). Each
 * value is the station's newest in the last 3 hours, from its own NDBC realtime file
 * (/api/premium/map/buoys/{id}, the map popup's route). Only mounted for Premium viewers.
 */
import sea from "@/generated/sea-breeze.json";
import { type BuoyDetailResponse, detailLines, newestTime } from "@/lib/buoy-detail";
import { compass } from "@/lib/buoys";
import { usePremiumData } from "@/lib/premium/client";
import { ownerLabel, type CoastalStation } from "@/lib/sea-breeze";
import { formatLocalTime } from "@/lib/time";

import { Skeleton, UpstreamDown } from "../states";

const COASTAL = sea.stations as unknown as Record<string, CoastalStation>;
const POLL_MS = 10 * 60_000; // NDBC files are refreshed about every 10 minutes
const SEA = "#1C6E9A";
const AIR = "#A39A88";

type Station = { id: string; name: string; owner: string; km: number; bearing: number; role: "water" | "buoy" | "both" }; // prettier-ignore

const placeName = (n: string) => n.replace(/^\d+\s+-\s+/, "");

export function WaterReadings({ stationId, tz }: { stationId: string; tz: string }) {
  const cfg = COASTAL[stationId];
  if (!cfg) return null;
  const lake = cfg.kind === "lake";
  const same = cfg.buoy?.id === cfg.water.id;
  const cards: Station[] = [{ ...cfg.water, role: same ? "both" : "water" }];
  if (cfg.buoy && !same) cards.push({ ...cfg.buoy, role: "buoy" });
  return (
    <section aria-labelledby="h-water-readings" data-testid="water-readings" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="h-water-readings" className="font-display text-[26px] font-bold tracking-[-0.02em]">{lake ? "Readings on the lake" : "Readings at the water"}</h2>
        <span className="text-[14px] text-text-2">Everything the NOAA stations on the water near {stationId} reported in the last 3 hours.</span>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {cards.map((s) => <ReadingCard key={s.id} s={s} sid={stationId} tz={tz} />)}
      </div>
      {!cfg.buoy ? (
        <p className="text-[13px] text-text-2" data-testid="water-readings-no-buoy">
          {lake
            ? "NOAA's Lake Michigan buoys are taken out of the water for the winter; none near Chicago was reporting when this list was last checked."
            : "No NOAA offshore buoy within 150 km was reporting sea temperature and waves when this list was last checked."}{" "}
          Checked {sea.buoys_checked}.
        </p>
      ) : null}
      <p className="text-[12px] text-muted" data-testid="water-readings-source">
        NOAA National Data Buoy Center realtime files (NOS/CO-OPS coastal stations through NDBC). Each value is the station&apos;s newest in the last 3 hours, so values can be from different times; a value a station doesn&apos;t measure is left out. Wave height is the significant wave height.
      </p>
    </section>
  ); // prettier-ignore
}

function ReadingCard({ s, sid, tz }: { s: Station; sid: string; tz: string }) {
  const res = usePremiumData<BuoyDetailResponse>(`/api/premium/map/buoys/${s.id}`, true, POLL_MS);
  const d = res.data;
  const lines = d ? detailLines(d) : [];
  const t = d ? newestTime(d) : null;
  const tag =
    s.role === "buoy"
      ? "OFFSHORE BUOY"
      : s.role === "both"
        ? "OFFSHORE BUOY · SEA-BREEZE STATION"
        : "SEA-BREEZE WATER STATION";
  return (
    <section aria-labelledby={`h-wr-${s.id}`} data-testid={`water-card-${s.id}`} className="flex min-w-0 flex-col gap-3 rounded-[14px] border border-border bg-surface px-5 py-5">
      <div className="flex flex-col gap-1">
        <span className="self-start rounded-full bg-[#E6F0F5] px-2 py-0.5 text-[10px] font-semibold tracking-[.06em] text-[#1C5A7A]">{tag}</span>
        <h3 id={`h-wr-${s.id}`} className="font-display text-[19px] font-semibold">{placeName(s.name)}</h3>
        <span className="font-mono text-[12px] text-muted">{s.id} · {Math.round(s.km)} km {compass(s.bearing)} of {sid} · {ownerLabel(s.owner)}</span>
      </div>
      {!d ? (
        res.status === "error" ? <UpstreamDown what="This station's readings" /> : <Skeleton className="h-[150px]" label={`Loading ${s.id}`} />
      ) : !lines.length ? (
        <p className="text-[13.5px] text-text-2" data-testid="water-card-none">No reading in the last 3 hours.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-hairline text-[14px]" data-testid="water-card-lines">
          {lines.map((l) => <li key={l} className="py-1.5">{l}</li>)}
        </ul>
      )}
      {d ? <TempChart series={d.series} tz={tz} /> : null}
      {d ? (
        <span className="text-[12px] text-muted">
          {t ? `Latest ${formatLocalTime(t, tz)}` : "Nothing in the last 3 hours"} · {s.owner === "NDBC" ? "NOAA NDBC" : `${ownerLabel(s.owner)} via NOAA NDBC`}{res.failed ? " · connection lost, retrying" : ""}
        </span>
      ) : null}
    </section>
  ); // prettier-ignore
}

/** Sea (blue) and air (grey) temperature over 24 hours, with the range in words. */
function TempChart({ series, tz }: { series: BuoyDetailResponse["series"]; tz: string }) {
  const pts = series.filter((r) => r.sea_f !== null || r.air_f !== null);
  if (pts.length < 2) return null;
  const W = 520, H = 120, L = 34, R = 8, T = 8, B = 22; // prettier-ignore
  const vals = pts.flatMap((r) => [r.sea_f, r.air_f]).filter((v): v is number => v !== null);
  const lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1); // prettier-ignore
  const t0 = Date.parse(pts[0]!.time), t1 = Date.parse(pts.at(-1)!.time); // prettier-ignore
  const x = (t: string) => L + ((Date.parse(t) - t0) / Math.max(1, t1 - t0)) * (W - L - R);
  const y = (v: number) => T + (1 - (v - lo) / Math.max(1, hi - lo)) * (H - T - B);
  const lineOf = (k: "sea_f" | "air_f") => {
    const s = pts.filter((r) => r[k] !== null);
    return s.length < 2
      ? null
      : s.map((r, i) => `${i ? "L" : "M"}${x(r.time).toFixed(1)},${y(r[k]!).toFixed(1)}`).join("");
  };
  const range = (k: "sea_f" | "air_f", name: string) => {
    const v = pts.map((r) => r[k]).filter((n): n is number => n !== null);
    return v.length ? `${name} ${Math.min(...v)}–${Math.max(...v)}°F` : null;
  };
  const words = [range("sea_f", "sea"), range("air_f", "air")].filter(Boolean).join(", ");
  const seaPath = lineOf("sea_f");
  const airPath = lineOf("air_f");
  return (
    <figure className="flex flex-col gap-1" data-testid="water-card-chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-hidden>
        {[lo, Math.round((lo + hi) / 2), hi].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--color-hairline)" />
            <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-muted)">{v}°</text>
          </g>
        ))}
        <text x={L} y={H - 6} fontSize="11" fill="var(--color-muted)">{formatLocalTime(pts[0]!.time, tz)}</text>
        <text x={W - R} y={H - 6} textAnchor="end" fontSize="11" fill="var(--color-muted)">{formatLocalTime(pts.at(-1)!.time, tz)}</text>
        {airPath ? <path d={airPath} fill="none" stroke={AIR} strokeWidth="2" /> : null}
        {seaPath ? <path d={seaPath} fill="none" stroke={SEA} strokeWidth="2.5" /> : null}
      </svg>
      <figcaption className="text-[12px] text-text-2">Last 24 hours: {words} ({seaPath ? "blue sea" : ""}{seaPath && airPath ? ", " : ""}{airPath ? "grey air" : ""}).</figcaption>
    </figure>
  ); // prettier-ignore
}
