"use client";

/**
 * The Nearby tab (v4.1, owner 2026-12-13, design design/v4/NearbyDetail.dc.html).
 * Premium: "Around KXXX right now" (4 tiles, the 6-hour chart, what changed nearby) and the
 * "Nearby stations" table whose rows open to the decoded latest METAR, that station's changes
 * and its raw report. Refreshed every 60 s while visible; values never blanked on an error.
 * Free and signed out (NearbyFree): names and distances only (data/nearby.yaml, built in), no
 * request to /api/premium/*; the tab's lock box follows.
 */
import Link from "next/link";
import { useId, useState } from "react";

import nearbyMeta from "@/generated/nearby.json";
import registry from "@/generated/stations.json";
import {
  arrowRotation,
  chartSummary,
  cloudsText,
  EVENT_COLOR,
  eventIds,
  hpaChange,
  lineColor,
  rainTile,
  readSort,
  RULES_TEXT,
  saveSort,
  SORT_LABEL,
  type SortMode,
  sortRows,
  upwindTile,
  valueAt,
  visText,
  vsText,
} from "@/lib/nearby";
import { usePremiumData } from "@/lib/premium/client";
import type { NearbyEvent, NearbyResponse, NearbyStation } from "@/lib/premium/types";
import { conversionTooltip, fmtFExact, fmtPossible } from "@/lib/temp";
import { formatLocalTime } from "@/lib/time";
import { formatWind } from "@/lib/units";

import { Skeleton, UpstreamDown } from "../states";

type Meta = {
  id: string;
  name: string;
  km: number;
  bearing: number;
  compass: string;
  settlement: boolean;
};
const META = nearbyMeta.stations as Record<string, Meta[]>;
const PAGES = new Set(registry.stations.map((s) => s.id));

const sources = (sid: string) =>
  `Sources: METAR (aviationweather.gov) and 5-minute ASOS via NOAA MADIS. "30 min" = change since the reading closest to 30 minutes ago. A station without a reading in the last 75 min shows "no recent reading". "vs ${sid}" = this station's reading minus ${sid}'s, both rounded °F.`;

const card = "flex flex-col rounded-[16px] border border-border bg-surface";
const lbl = "text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase";

// ---------------------------------------------------------------- free

/** Free and signed out: station names and distances only. */
export function NearbyFree({ stationId }: { stationId: string }) {
  const meta = META[stationId] ?? [];
  return (
    <section aria-labelledby="h-nearby" data-testid="nearby" className={`${card} overflow-hidden`}>
      <div className="flex flex-col gap-1 px-[22px] pt-[18px] pb-3">
        <h2 id="h-nearby" className="font-display text-[19px] font-semibold">Nearby stations</h2>
        <span className="text-[13px] text-muted">Public airport stations within 50 km of {stationId}. Readings are Premium.</span>
      </div>
      {!meta.length ? (
        <p className="px-[22px] pb-4 text-[13.5px] text-text-2">No public airport station within 50 km.</p>
      ) : (
        <ul data-testid="nearby-locked" aria-label={`Nearby stations of ${stationId}`} className="border-t border-hairline">
          {meta.map((m) => (
            <li key={m.id} data-testid="nearby-row" data-station={m.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-b border-hairline px-[22px] py-2.5 text-[13.5px] last:border-b-0">
              <span><b className="font-mono">{m.id}</b> <span className="text-muted">{m.name}</span></span>
              <span className="font-mono text-text-2">{Math.round(m.km)} km {m.compass}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- Premium

export function NearbyStations({ stationId, tz }: { stationId: string; tz: string }) {
  const data = usePremiumData<NearbyResponse>(`/api/premium/stations/${stationId}/nearby`, true);
  const d = data.data;
  const meta = META[stationId] ?? [];
  if (!meta.length) {
    return (
      <section aria-labelledby="h-nearby" data-testid="nearby" className={`${card} p-[22px]`}>
        <h2 id="h-nearby" className="font-display text-[19px] font-semibold">Nearby stations</h2>
        <p className="text-[13.5px] text-text-2">No public airport station within 50 km.</p>
      </section>
    ); // prettier-ignore
  }
  if (!d) {
    return data.status === "error" ? <UpstreamDown what="Nearby stations" /> : <Skeleton className="h-[900px]" label="Loading nearby stations" />;
  } // prettier-ignore
  return (
    <div className="flex flex-col gap-5" data-testid="nearby">
      <Around d={d} tz={tz} />
      <Table d={d} tz={tz} failed={data.failed} />
    </div>
  );
}

function Tile({
  label,
  value,
  sub,
  testId,
}: {
  label: string;
  value: string;
  sub: string;
  testId: string;
}) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-0.5 rounded-[12px] bg-[#F7F8F6] px-3.5 py-3">
      <span className={lbl}>{label}</span>
      <span className="truncate font-display text-[22px] font-semibold sm:text-[24px]" title={value}>{value}</span>
      <span className="text-[12px] text-muted">{sub}</span>
    </div>
  ); // prettier-ignore
}

function Around({ d, tz }: { d: NearbyResponse; tz: string }) {
  const sid = d.station_id;
  const home = d.stations.find((r) => r.is_settlement);
  const w = home?.latest?.wind;
  const wind = w
    ? formatWind({ dir: w.dir_deg, kt: w.kt, gust: w.gust_kt, variable: w.variable })
    : "—";
  const s = d.summary;
  const range =
    s && s.range_lo !== null
      ? s.range_lo === s.range_hi
        ? `${s.range_lo}°`
        : `${s.range_lo}–${s.range_hi}°`
      : "—";
  const up = upwindTile(d);
  const rain = rainTile(d, tz);
  return (
    <section aria-labelledby="h-around" data-testid="nearby-around" className={`${card} gap-3.5 px-4 py-5 sm:px-[22px]`}>
      <div className="flex flex-col gap-1">
        <h2 id="h-around" className="font-display text-[19px] font-semibold">Around {sid} right now</h2>
        <span className="text-[13px] text-muted" data-testid="nearby-sub">
          {d.stations.length} stations within 50 km · {sid} wind {wind} · updated {formatLocalTime(d.generated_at, tz)}
        </span>
      </div>
      {d.notice ? (
        <p role="status" data-testid="nearby-notice" className="rounded-[10px] border border-[#F0C987] bg-[#FFF6E5] px-3.5 py-2.5 text-[13.5px] text-[#6B3A00]">{d.notice.text}</p>
      ) : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile testId="tile-range" label="Nearby range now" value={range} sub={s && s.range_lo !== null ? `${s.range_count} stations · spread ${s.range_hi! - s.range_lo}°` : "no recent readings"} />
        <Tile testId="tile-warmest" label="Warmest nearby" value={s?.warmest.length ? s.warmest.join(" · ") : "—"}
          sub={s?.warmest_f != null ? `${s.warmest_f}°${s.warmest_vs_settlement != null ? `, ${vsText(s.warmest_vs_settlement)} vs ${sid}` : ""}` : "no recent nearby reading"} />
        <Tile testId="tile-upwind" label={`Upwind of ${sid}`} value={up.value} sub={up.sub} />
        <Tile testId="tile-rain" label="Rain nearby" value={rain.value} sub={rain.sub} />
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Chart d={d} tz={tz} />
        <Events events={d.events ?? []} tz={tz} />
      </div>
    </section>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- the 6-hour chart

const CX0 = 48;
const CXW = 1052;
const CY0 = 18;
const CYH = 130;

function Chart({ d, tz }: { d: NearbyResponse; tz: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const sumId = `nearby-sum-${d.station_id}`;
  const series = (d.series ?? []).filter((s) => s.points.length);
  const end = Date.parse(d.generated_at);
  const start = end - 6 * 3_600_000;
  const x = (ms: number) => CX0 + ((ms - start) / (end - start)) * CXW;
  const all = series.flatMap((s) => s.points.map((p) => p.f));
  const lo = all.length ? Math.floor(Math.min(...all)) - 1 : 0;
  const hi = all.length ? Math.ceil(Math.max(...all)) + 1 : 10;
  const y = (f: number) => CY0 + CYH - ((f - lo) / Math.max(1, hi - lo)) * CYH;
  const step = Math.max(1, Math.ceil((hi - lo) / 3));
  const grid: number[] = [];
  for (let g = Math.ceil(lo / step) * step; g <= hi; g += step) grid.push(g);
  const ids = d.stations.map((r) => r.station_id);
  const color = (sid: string) => lineColor(ids, sid, d.station_id);
  // labels at the right end, nudged apart so they don't overlap
  const labels = series
    .map((s) => ({ sid: s.station_id, y: y(s.points.at(-1)!.f) + 4 }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++)
    if (labels[i]!.y - labels[i - 1]!.y < 11) labels[i]!.y = labels[i - 1]!.y + 11;
  // keep them inside the plot: push the stack back up from the bottom if it ran over
  for (let i = labels.length - 1; i >= 0; i--) {
    const limit = i === labels.length - 1 ? CY0 + CYH + 8 : labels[i + 1]!.y - 11;
    if (labels[i]!.y > limit) labels[i]!.y = limit;
  }
  const ticks = [0, 2, 4, 6].map((h) => start + h * 3_600_000);
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * 1160;
    setHover(Math.min(end, Math.max(start, start + ((vx - CX0) / CXW) * (end - start))));
  };
  const tip =
    hover === null
      ? []
      : series
          .map((s) => ({ sid: s.station_id, f: valueAt(s, hover) }))
          .filter((t) => t.f !== null)
          .sort((a, b) => b.f! - a.f!);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className={lbl}>Temperature, last 6 hours (5-minute where available)</span>
      <div className="relative">
        <svg viewBox="0 0 1160 175" width="100%" role="img" aria-labelledby={sumId} className="block touch-none" data-testid="nearby-chart" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {grid.map((g) => (
            <g key={g}>
              <path d={`M${CX0} ${y(g).toFixed(1)} H${CX0 + CXW}`} stroke="#ECEFEC" />
              <text x={42} y={y(g) + 4} textAnchor="end" fontFamily="JetBrains Mono" fontSize={10.5} fill="#56625F">{g}°</text>
            </g>
          ))}
          {ticks.map((ms) => <text key={ms} x={x(ms)} y={168} textAnchor="middle" fontFamily="Inter" fontSize={10.5} fill="#56625F">{formatLocalTime(new Date(ms).toISOString(), tz)}</text>)}
          {series.map((s) => {
            const home = s.station_id === d.station_id;
            const path = s.points.map((p, i) => `${i ? "L" : "M"}${x(Date.parse(p.t)).toFixed(1)} ${y(p.f).toFixed(1)}`).join(" ");
            return (
              <g key={s.station_id} data-testid="nearby-line" data-station={s.station_id} data-source={s.source}>
                <path d={path} fill="none" stroke={color(s.station_id)} strokeWidth={home ? 3 : 1.6} strokeLinejoin="round" strokeDasharray={s.source === "metar" ? "2 4" : undefined} />
                {s.source === "metar" ? s.points.map((p) => <circle key={p.t} cx={x(Date.parse(p.t))} cy={y(p.f)} r={home ? 3.5 : 2.8} fill={color(s.station_id)} />) : null}
              </g>
            );
          })}
          {labels.map((l) => <text key={l.sid} x={CX0 + CXW + 6} y={l.y} fontFamily="JetBrains Mono" fontSize={10.5} fontWeight={l.sid === d.station_id ? 700 : 400} fill={color(l.sid)}>{l.sid}</text>)}
          {hover !== null ? <path d={`M${x(hover).toFixed(1)} ${CY0} V${CY0 + CYH}`} stroke="#101A1C" strokeDasharray="3 3" /> : null}
          {!series.length ? <text x={574} y={90} textAnchor="middle" fontFamily="Inter" fontSize={12} fill="#56625F">No readings in the last 6 hours</text> : null}
        </svg>
        {hover !== null && tip.length ? (
          <div role="status" data-testid="nearby-tooltip" className="pointer-events-none absolute top-1 rounded-[8px] border border-border bg-surface px-2.5 py-1.5 text-[12px] shadow-[0_4px_12px_rgba(16,26,28,.12)]"
            style={x(hover) > 700 ? { right: `${((1160 - x(hover)) / 1160) * 100 + 1}%` } : { left: `${(x(hover) / 1160) * 100 + 1}%` }}>
            <b className="block">{formatLocalTime(new Date(hover).toISOString(), tz)}</b>
            {tip.map((t) => <span key={t.sid} className="block font-mono" style={{ color: color(t.sid) }}>{t.sid} {t.f!.toFixed(1)} °F</span>)}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted-2">
        <span><span className="inline-block w-[18px] border-t-2 border-ink align-middle" /> 5-minute readings</span>
        <span><span className="inline-block w-[18px] border-t-2 border-dotted border-ink align-middle" /> ● METAR only</span>
        <span>{d.station_id} bold</span>
      </div>
      <p id={sumId} className="text-[12.5px] text-text-2" data-testid="nearby-summary">Summary: {chartSummary(d, tz)}</p>
    </div>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- events

function EventRow({ e, tz, showIds = true }: { e: NearbyEvent; tz: string; showIds?: boolean }) {
  return (
    <li data-testid="nearby-event" className={`grid gap-2 border-b border-hairline py-[7px] text-[13px] ${showIds ? "grid-cols-[70px_96px_1fr]" : "grid-cols-[74px_1fr]"}`}>
      <span className="font-mono text-muted-2">{formatLocalTime(e.at, tz)}</span>
      {showIds ? <b className="font-mono" style={{ color: EVENT_COLOR[e.kind] }}>{eventIds(e)}</b> : null}
      <span>{e.text}{e.report_type === "SPECI" ? " (SPECI)" : ""}</span>
    </li>
  ); // prettier-ignore
}

function Events({ events, tz }: { events: NearbyEvent[]; tz: string }) {
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, 8);
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="nearby-events">
      <span className={lbl}>What&apos;s happening nearby · last 3 hours</span>
      {events.length ? (
        <ul>{shown.map((e) => <EventRow key={`${e.at}${e.text}${eventIds(e)}`} e={e} tz={tz} />)}</ul>
      ) : (
        <p className="border-b border-hairline py-[7px] text-[13px]">No changes beyond routine readings</p>
      )}
      {events.length > 8 ? (
        <button type="button" onClick={() => setAll((a) => !a)} className="self-start py-1 text-[13px] text-brand underline">{all ? "Show fewer" : `Show all (${events.length})`}</button>
      ) : null}
      <span className="pt-1 text-[11.5px] text-muted-2">{RULES_TEXT}</span>
    </div>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- the table

const COLS = "sm:grid-cols-[26px_210px_92px_64px_62px_54px_60px_200px_132px_110px_minmax(0,1fr)]";

function WindCell({ s }: { s: NearbyStation }) {
  const w = s.latest?.wind;
  const det = s.detail;
  if (!w) return <span className="font-mono">—</span>;
  const full = formatWind({
    dir: w.dir_deg,
    kt: w.kt,
    gust: w.gust_kt,
    variable: w.variable,
    varFrom: det?.wind_var_from,
    varTo: det?.wind_var_to,
  });
  const g = / gust \d+/.exec(full);
  return (
    <span className="font-mono text-[13px]">
      {w.dir_deg !== null && w.kt ? (
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden className="mr-1 inline align-[-2px]" style={{ transform: `rotate(${arrowRotation(w.dir_deg)}deg)` }}><path d="M12 3 L18 15 L12 12 L6 15 Z" fill="#2A3533" /></svg>
      ) : null}
      {g ? <>{full.slice(0, g.index)}<span className="text-premium-text">{g[0]}</span>{full.slice(g.index + g[0].length)}</> : full}
    </span>
  ); // prettier-ignore
}

function Table({ d, tz, failed }: { d: NearbyResponse; tz: string; failed: boolean }) {
  const [mode, setMode] = useState<SortMode>(readSort);
  const [open, setOpen] = useState<string | null>(null);
  const sid = d.station_id;
  const rows = sortRows(d.stations, mode);
  const pick = (m: SortMode) => {
    setMode(m);
    saveSort(m);
  };
  return (
    <section aria-labelledby="h-nearby-table" data-testid="nearby-table" className={`${card} overflow-hidden`}>
      <div className="flex flex-wrap justify-between gap-2 px-4 pt-[18px] pb-1.5 sm:px-[22px]">
        <div className="flex flex-col gap-1">
          <h2 id="h-nearby-table" className="font-display text-[19px] font-semibold">Nearby stations</h2>
          <span className="text-[13px] text-muted">Click a station to see its full report, recent changes and raw METAR</span>
        </div>
        <div role="group" aria-label="Sort stations" className="flex self-start rounded-[9px] bg-[#E7EAE6] p-[3px]">
          {(["distance", "upwind", "warmest"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => pick(m)} data-testid={`sort-${m}`}
              className={`min-h-9 rounded-[7px] px-3 text-[13px] font-medium ${mode === m ? "bg-surface text-ink shadow-[0_1px_2px_rgba(16,26,28,.14)]" : "text-muted hover:text-ink"}`}>{SORT_LABEL[m]}</button>
          ))}
        </div>
      </div>
      <div className="sm:overflow-x-auto" tabIndex={0} role="region" aria-label="Nearby stations table">
        <div className="sm:min-w-[1200px]">
          <div aria-hidden className={`hidden gap-2.5 px-4 py-2.5 text-[11px] font-semibold tracking-[.06em] text-muted uppercase sm:grid ${COLS}`}>
            <span /><span>Station</span><span>Distance</span><span>Now</span><span>vs {sid}</span><span>30 min</span><span>Dew pt</span><span>Wind</span><span>Sky</span><span>Weather</span><span className="text-right">Reading</span>
          </div>
          <ul>
            {rows.map((s) => <Row key={s.station_id} s={s} tz={tz} open={open === s.station_id} onToggle={() => setOpen((o) => (o === s.station_id ? null : s.station_id))} />)}
          </ul>
        </div>
      </div>
      <p className="bg-[#F7F8F6] px-4 py-3 text-xs text-muted-2 sm:px-[22px]">
        {sources(sid)}{failed ? " · Connection lost · retrying" : ""}
      </p>
    </section>
  ); // prettier-ignore
}

function Row({
  s,
  tz,
  open,
  onToggle,
}: {
  s: NearbyStation;
  tz: string;
  open: boolean;
  onToggle: () => void;
}) {
  const panel = useId();
  const t = s.latest?.temp ?? null;
  const tip = t ? conversionTooltip(t) : "";
  const now = t ? `${t.f_rounded}°` : "—";
  const vs = s.is_settlement ? "" : vsText(s.vs_settlement);
  const ch = s.change_30
    ? `${s.change_30.f_rounded > 0 ? "+" : s.change_30.f_rounded < 0 ? "−" : ""}${Math.abs(s.change_30.f_rounded)}°`
    : "—";
  const wx = s.detail?.weather ?? [];
  const age = s.no_recent_reading
    ? "no recent reading"
    : s.latest
      ? `${s.latest.age_minutes < 1 ? "just now" : `${s.latest.age_minutes} min ago`} · ${s.latest.source === "hfmetar" ? "5-MIN" : s.latest.source.toUpperCase()}`
      : "—";
  return (
    <li data-testid="nearby-row" data-station={s.station_id} className={`border-t border-hairline ${s.is_settlement ? "bg-[#F7F8F6]" : ""}`}>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={onToggle}
        className={`grid w-full cursor-pointer grid-cols-[20px_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1 px-4 py-3 text-left text-[13.5px] hover:bg-[#F1F3F0] focus-visible:outline-2 focus-visible:outline-brand ${COLS}`}>
        <span aria-hidden className="font-mono text-[14px] text-muted max-sm:row-span-2">{open ? "▾" : "▸"}</span>
        {/* phone: two lines */}
        <span className="flex items-baseline justify-between gap-2 sm:hidden">
          <span><b className="font-mono">{s.station_id}</b>{s.upwind ? <Upwind /> : null}</span>
          <span><span className="font-display text-[18px] font-semibold">{now}</span>{vs ? <span className="ml-2 font-mono text-[12.5px] font-semibold text-muted">{vs}</span> : null}</span>
        </span>
        <span className="col-start-2 flex justify-between gap-2 text-[12.5px] text-muted sm:hidden">
          <WindCell s={s} /><span>{s.is_settlement ? "settlement station" : `${Math.round(s.distance_km)} km ${s.compass ?? ""}`}</span>
        </span>
        {/* desktop: the columns */}
        <span className="hidden min-w-0 sm:block">
          <b className="font-mono">{s.station_id}</b>{s.upwind ? <Upwind /> : null}
          <span className="block truncate text-[12px] text-muted" title={s.name}>{s.is_settlement ? `${s.name} · settlement station` : s.name}{s.also_settlement ? " · also a settlement station" : ""}</span>
        </span>
        <span className="hidden font-mono sm:block">{s.is_settlement ? "—" : `${Math.round(s.distance_km)} km ${s.compass ?? ""}`}</span>
        <span className="hidden font-display text-[19px] font-semibold sm:block" title={tip}>{now}{tip ? <span className="sr-only">{` (${tip})`}</span> : null}</span>
        <span className={`hidden font-mono font-semibold sm:block ${s.vs_settlement && s.vs_settlement > 0 ? "text-[#8A4100]" : s.vs_settlement && s.vs_settlement < 0 ? "text-[#1D4E89]" : "text-muted"}`}>{vs}</span>
        <span className="hidden font-mono sm:block" data-testid="cell-30" title={s.change_30 ? `${s.change_30.f.toFixed(1)} °F unrounded, over ${Math.round(s.change_30.minutes)} min` : "No reading 20–40 min earlier"}>{ch}</span>
        <span className="hidden font-mono sm:block" title={s.detail?.dewpt_f_exact != null ? `${s.detail.dewpt_f_exact.toFixed(1)} °F unrounded` : undefined}>{s.detail?.dewpt_f != null ? `${s.detail.dewpt_f}°` : "—"}</span>
        <span className="hidden sm:block" data-testid="cell-wind"><WindCell s={s} /></span>
        <span className="hidden font-mono text-[12.5px] sm:block">{cloudsText(s.detail?.clouds)}</span>
        <span className="hidden sm:block">{wx.length ? wx.map((w) => <span key={w.code} className="mr-1 inline-block rounded-full bg-[#E6EEF7] px-2 py-0.5 text-[11px] font-semibold text-[#1D4E89]">{w.text}</span>) : <span className="text-[#8A938F]">—</span>}</span>
        <span className={`hidden text-right text-[12.5px] sm:block ${s.no_recent_reading ? "text-[#8A4100]" : "text-muted-2"}`}>{age}</span>
      </button>
      <div id={panel} hidden={!open} data-testid="nearby-detail">
        {open ? <Detail s={s} tz={tz} /> : null}
      </div>
    </li>
  ); // prettier-ignore
}

function Upwind() {
  return <span className="ml-1.5 rounded bg-[#E6F2F1] px-1.5 py-0.5 align-[1px] text-[10px] font-semibold tracking-[.04em] text-brand">UPWIND</span>; // prettier-ignore
}

function DTile({
  label,
  value,
  sub,
  title,
}: {
  label: string;
  value: string;
  sub: React.ReactNode;
  title?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col rounded-[10px] border border-hairline bg-surface px-3 py-2.5" title={title}>
      <span className={lbl}>{label}</span>
      <span className="font-mono text-[14.5px] font-semibold">{value}</span>
      <span className="text-[11.5px] text-muted-2">{sub}</span>
    </div>
  ); // prettier-ignore
}

function Detail({ s, tz }: { s: NearbyStation; tz: string }) {
  const m = s.detail;
  const t = (iso: string) => formatLocalTime(iso, tz);
  const ev = s.events ?? [];
  const hi = s.high_so_far;
  const pc = m?.pressure_change_3h ? hpaChange(m.pressure_change_3h.hpa) : null;
  return (
    <div className="grid grid-cols-1 gap-[18px] px-4 pt-1 pb-[18px] sm:pl-[52px] lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-2.5">
        {m ? (
          <>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" data-testid="detail-tiles">
              <DTile label="Exact temp" value={m.temp ? `${fmtFExact(m.temp)} °F` : "—"} title={m.temp ? conversionTooltip(m.temp) : undefined}
                sub={!m.temp ? "no temperature in the report" : m.temp.precision === "tenths_c" ? "from METAR T group" : `whole °C in the report${fmtPossible(m.temp) ? ` · reading ${fmtPossible(m.temp)}` : ""}`} />
              <DTile label="Dew point · RH" value={`${m.dewpt_f != null ? `${m.dewpt_f}°` : "—"} · ${m.rh != null ? `${m.rh}%` : "—"}`} sub="RH computed from temp and dew point" />
              <DTile label="High so far" value={hi ? `${hi.temp.f_rounded}°` : "—"} title={hi ? conversionTooltip(hi.temp) : undefined} sub={hi ? `${t(hi.observed_at)} · since midnight LST` : "no reading this climate day"} />
              <DTile label="Rain last hour" value={m.precip_1h_trace ? "Trace" : m.precip_1h_in != null ? `${m.precip_1h_in.toFixed(2)} in` : "—"}
                sub={m.precip_1h_trace ? "P0000: a trace, less than 0.01 in" : m.precip_1h_in != null ? "METAR P group" : "no P group in the report"} />
              <DTile label="Pressure" value={m.pressure_hpa != null ? `${m.pressure_hpa.toFixed(1)} hPa` : "—"}
                sub={<>{m.pressure_source === "slp" ? "SLP" : m.pressure_source === "altimeter" ? "altimeter, converted" : "not reported"} · 3 h change {pc ? <b style={{ color: pc.falling ? "#1D4E89" : "#4A5552" }}>{pc.text}</b> : "—"}{m.pressure_change_3h?.source === "5appp" ? " (5appp group)" : ""}</>} />
              <DTile label="Visibility" value={visText(m.vis_mi)} sub="statute miles" />
              <DTile label="Clouds" value={cloudsText(m.clouds)} sub={m.clouds?.kind === "ceiling" ? "lowest ceiling" : m.clouds ? "lowest layer" : "no sky group"} />
              <DTile label="Peak wind" value={m.peak_wind ? `${m.peak_wind.kt} kt from ${String(m.peak_wind.dir_deg).padStart(3, "0")}°` : "—"} sub={m.peak_wind?.at ? `at ${t(m.peak_wind.at)} · RMK PK WND` : "RMK PK WND"} />
            </div>
            <div className="rounded-[10px] bg-ink px-3 py-2.5 text-[#E8ECEA]" data-testid="detail-raw">
              <span className="text-[11px] font-semibold tracking-[.06em] text-[#9FB0AC] uppercase">Latest report (raw) · {m.report_type} {t(m.observed_at)}</span>
              <div className="mt-1 font-mono text-[12.5px] break-all">{m.raw}</div>
            </div>
          </>
        ) : (
          <p className="text-[13.5px] text-muted">No METAR or SPECI from {s.station_id} in the last 6 hours{s.latest ? "; the reading above is 5-minute data" : ""}.</p>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <span className={lbl}>What changed in the last 3 hours</span>
        {ev.length ? <ul>{ev.map((e) => <EventRow key={`${e.at}${e.text}`} e={e} tz={tz} showIds={false} />)}</ul> : <p className="border-b border-hairline py-1.5 text-[13px]">No changes beyond routine readings</p>}
        <span className="text-[11.5px] text-muted-2">Built from METAR and SPECI reports for this station. Facts only.</span>
        {PAGES.has(s.station_id) ? <Link href={`/station/${s.station_id}`} className="text-[13px]">Open {s.station_id} station page →</Link> : null}
      </div>
    </div>
  ); // prettier-ignore
}
