"use client";

/**
 * v4 Part C, the History tab (owner 2026-12-12, design design/v4/History.dc.html): one climate day
 * of a station, ?date=YYYY-MM-DD (default: yesterday, the last whole day). Free: the date and the
 * official CLI high and low (/api/stations/{id}/history-free). Premium: everything else, from
 * /api/premium/stations/{id}/history; free visitors never request it (the tab's gate).
 */
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Skeleton } from "@/components/states";
import {
  addDays,
  chipLabel,
  cliKind,
  cliTime,
  climateToday,
  comparison,
  dayRows,
  daySummary,
  dayTitle,
  fiveMinuteNote,
  isDstDay,
  nbmText,
  nbmVsCli,
  recentDays,
  retentionNote,
  validDay,
  vsCli,
  windowText,
} from "@/lib/history";
import { useNow } from "@/lib/hooks";
import { usePremiumData } from "@/lib/premium/client";
import type { HistoryFreeResponse, HistoryResponse } from "@/lib/premium/types";
import { fmtFExact, spokenTemp } from "@/lib/temp";
import { formatLocalTime, formatZulu, tzAbbrev } from "@/lib/time";
import { formatWind } from "@/lib/units";

interface Props {
  stationId: string;
  tz: string;
  stdOffsetMin: number;
}

/** The day in the URL (a real date, not in the future), else yesterday; null until mounted. */
function useDay(stdOffsetMin: number): { day: string; today: string } | null {
  const now = useNow(60_000);
  const q = useSearchParams().get("date");
  if (now === null) return null;
  const today = climateToday(now, stdOffsetMin);
  return { day: validDay(q, today) ?? addDays(today, -1), today };
}

const href = (sid: string, d: string) => `/station/${sid}/history?date=${d}`;

function DayPicker({ sid, day, today }: { sid: string; day: string; today: string }) {
  const router = useRouter();
  const chip = (on: boolean) =>
    `inline-flex min-h-9 items-center rounded-[7px] px-3 text-[13px] font-medium no-underline ${on ? "bg-surface text-ink shadow-[0_1px_2px_rgba(16,26,28,.14)]" : "text-muted hover:text-ink"}`;
  const btn =
    "inline-flex min-h-9 items-center rounded-[8px] border border-[#CFD5D1] bg-surface px-3.5 text-[13px] font-medium text-text-2 no-underline hover:text-ink";
  return (
    <section aria-label="Pick a day" data-testid="history-picker" className="flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-[16px] border border-border bg-surface px-[18px] py-3.5">
      <Link href={href(sid, addDays(day, -1))} scroll={false} className={btn} aria-label="Previous day">← Prev</Link>
      <div role="group" aria-label="Recent days" className="flex flex-wrap gap-1.5 rounded-[9px] bg-[#E7EAE6] p-[3px]">
        {recentDays(today).map((d) => (
          <Link key={d} href={href(sid, d)} scroll={false} aria-current={d === day ? "date" : undefined} className={chip(d === day)}>{chipLabel(d)}</Link>
        ))}
      </div>
      {day < today ? <Link href={href(sid, addDays(day, 1))} scroll={false} className={btn} aria-label="Next day">Next →</Link> : <span className={`${btn} opacity-50`} aria-disabled>Next →</span>}
      <label className="flex items-center gap-2 text-[13.5px] sm:ml-auto">
        Any date
        <input type="date" value={day} max={today} data-testid="history-date"
          onChange={(e) => { const d = validDay(e.target.value, today); if (d) router.push(href(sid, d), { scroll: false }); }}
          className="h-[38px] rounded-[8px] border border-[#CFD5D1] bg-surface px-2.5 text-[14px]" />
      </label>
    </section>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- free

export function HistoryFree({ stationId, tz, stdOffsetMin }: Props) {
  const d = useDay(stdOffsetMin);
  const day = d?.day ?? null;
  const [res, setRes] = useState<{ day: string; data: HistoryFreeResponse | null } | null>(null);
  useEffect(() => {
    if (!day) return;
    let live = true;
    fetch(`/api/stations/${stationId}/history-free?date=${day}`)
      .then(async (r) => (r.ok ? ((await r.json()) as HistoryFreeResponse) : null))
      .catch(() => null)
      .then((data) => { if (live) setRes({ day, data }); }); // prettier-ignore
    return () => {
      live = false;
    };
  }, [stationId, day]);
  if (!d) return <Skeleton className="h-[160px]" label="Loading" />;
  const data = res?.day === d.day ? res.data : undefined;
  const cli = data?.cli;
  return (
    <>
      <DayPicker sid={stationId} day={d.day} today={d.today} />
      <section data-testid="history-free-day" className="flex flex-col gap-1.5 rounded-[16px] border border-border bg-surface px-[22px] py-[18px]">
        <h3 className="font-display text-[19px] font-semibold">{dayTitle(d.day)}{cli ? ` · ${cliKind(cli)}` : ""}</h3>
        {data === undefined ? <span className="text-[14px] text-muted">Loading…</span> : !cli ? (
          <span className="text-[14px] text-muted">The CLI for this day is unavailable right now.</span>
        ) : cli.status === "ok" ? (
          <span className="font-mono text-[14px]" data-testid="history-free-cli">CLI high {cli.max_f ?? "—"}° · low {cli.min_f ?? "—"}°</span>
        ) : (
          <span className="text-[14px] text-muted">{cli.reason}</span>
        )}
        <span className="text-[12px] text-muted-2">Official NWS Daily Climate Report (CLI){cli?.issued_at ? `, issued ${dateTime(cli.issued_at, tz)} ${tzAbbrev(cli.issued_at, tz)}` : ""}.</span>
      </section>
    </>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- Premium

export function HistoryDay({ stationId, tz, stdOffsetMin }: Props) {
  const d = useDay(stdOffsetMin);
  const url = d ? `/api/premium/stations/${stationId}/history?date=${d.day}` : "";
  const res = usePremiumData<HistoryResponse>(url, !!d, d && d.day === d.today ? 60_000 : 900_000);
  if (!d) return <Skeleton className="h-[900px]" label="Loading history" />;
  const h = res.data && res.data.date === d.day ? res.data : null;
  return (
    <div className="flex flex-col gap-5" data-testid="history">
      <DayPicker sid={stationId} day={d.day} today={d.today} />
      {!h ? (
        res.status === "error" ? <p className="text-[14px] text-muted">This day is unavailable right now.</p> : <Skeleton className="h-[800px]" label="Loading the day" />
      ) : (
        <Day h={h} sid={stationId} tz={tz} />
      )}
    </div>
  ); // prettier-ignore
}

function Day({ h, sid, tz }: { h: HistoryResponse; sid: string; tz: string }) {
  const cmp = comparison(h);
  const dst = isDstDay(h);
  const c = h.cli;
  const t = (iso: string) => formatLocalTime(iso, tz);
  const m = h.highest_metar;
  const f = h.highest_five_minute;
  return (
    <>
      <section className="flex flex-col gap-1.5">
        <h3 className="font-display text-[26px] font-bold tracking-[-0.02em]" data-testid="history-title">{dayTitle(h.date)}</h3>
        <span className="text-[14px] text-muted" data-testid="history-subtitle">
          Climate day {windowText(h.day_start, tz)} · {h.is_today ? "today, so far" : cliKind(c)}
          {cmp ? <> · <b className="text-premium-text">{cmp}</b></> : null}
        </span>
      </section>
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4" data-testid="history-tiles">
        <Tile testId="tile-cli-high" bg="bg-[#FBF1E8]" color="text-temp" label="Official CLI high" value={c.status === "ok" && c.max_f != null ? `${c.max_f}°` : "—"}
          sub={c.status === "ok" ? `${cliTime(c.max_time_local, dst)} · ${c.covers.kind === "final" ? "final" : "intraday"}${c.issued_at ? `, issued ${dateTime(c.issued_at, tz)}` : ""}` : (c.reason ?? "No CLI")} />
        <Tile testId="tile-cli-low" bg="bg-[#EEF3F8]" color="text-[#1D4E89]" label="Official CLI low" value={c.status === "ok" && c.min_f != null ? `${c.min_f}°` : "—"}
          sub={c.status === "ok" ? cliTime(c.min_time_local, dst) : (c.reason ?? "No CLI")} />
        <Tile testId="tile-metar-high" label="Highest hourly METAR" value={m?.temp ? `${m.temp.f_rounded}°` : "—"} title={m?.temp ? spokenTemp("Highest hourly METAR", m.temp, t(m.observed_at)) : undefined}
          sub={m?.temp ? `${t(m.observed_at)} · ${fmtFExact(m.temp)} °F` : "No hourly METAR with a temperature"} />
        <Tile testId="tile-five-high" label="Highest 5-minute" value={f ? `${f.temp.f_rounded}°` : "—"} title={f ? spokenTemp("Highest 5-minute reading", f.temp, t(f.observed_at)) : undefined}
          sub={f ? `${t(f.observed_at)} · ${f.value_c} °C → ${fmtFExact(f.temp)} °F` : (fiveMinuteNote(h) ?? "—")} />
      </div>
      <DayChart h={h} tz={tz} />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Forecasts h={h} tz={tz} />
        <Reports h={h} sid={sid} tz={tz} />
      </div>
      <span className="text-[12.5px] text-muted-2" data-testid="history-retention">{retentionNote(h.retention)}</span>
    </>
  ); // prettier-ignore
}

function dateTime(iso: string, tz: string): string {
  const d = new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(iso));
  return `${d} ${formatLocalTime(iso, tz)}`;
} // prettier-ignore

function Tile({ label, value, sub, testId, bg = "bg-[#F7F8F6]", color = "text-ink", title }: { label: string; value: string; sub: string; testId: string; bg?: string; color?: string; title?: string }) {
  return (
    <div data-testid={testId} title={title} className={`flex min-w-0 flex-col gap-0.5 rounded-[12px] px-4 py-3.5 ${bg}`}>
      <span className="text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase">{label}</span>
      <span className={`font-display text-[30px] font-semibold ${color}`}>{value}</span>
      <span className="font-mono text-[12px] text-muted">{sub}</span>
    </div>
  );
} // prettier-ignore

// ---------------------------------------------------------------- the day chart

type Var = "temp" | "dewpt" | "wind";
const X0 = 56;
const XW = 1104;
const GAP_5 = 20 * 60_000; // a longer gap between 5-minute readings breaks the line

interface Pt {
  ms: number;
  v: number;
  title: string;
}

function series(h: HistoryResponse, v: Var, tz: string): { five: Pt[]; metar: Pt[]; gust: Pt[] } {
  const t = (iso: string) => formatLocalTime(iso, tz);
  const f1 = (c: number) => Math.round((c * 1.8 + 32) * 10) / 10;
  const five: Pt[] = [];
  const metar: Pt[] = [];
  const gust: Pt[] = [];
  for (const r of h.readings) {
    const ms = Date.parse(r.observed_at);
    if (v === "temp" && r.temp) five.push({ ms, v: r.temp.f_exact, title: spokenTemp("5-minute", r.temp, t(r.observed_at)) });
    if (v === "dewpt" && r.dewpt_c != null) five.push({ ms, v: f1(r.dewpt_c), title: `5-minute dew point ${f1(r.dewpt_c)} °F (${r.dewpt_c} °C) at ${t(r.observed_at)}` });
    if (v === "wind" && r.wind_kt != null) five.push({ ms, v: r.wind_kt, title: `5-minute wind ${r.wind_kt} kt at ${t(r.observed_at)}` });
    if (v === "wind" && r.gust_kt != null) gust.push({ ms, v: r.gust_kt, title: `5-minute gust ${r.gust_kt} kt at ${t(r.observed_at)}` });
  }
  for (const m of h.metars) {
    if (m.superseded) continue;
    const ms = Date.parse(m.observed_at);
    if (v === "temp" && m.temp) metar.push({ ms, v: m.temp.f_exact, title: spokenTemp(m.report_type, m.temp, t(m.observed_at)) });
    if (v === "dewpt" && m.dewpt_c != null) metar.push({ ms, v: f1(m.dewpt_c), title: `${m.report_type} dew point ${m.dewpt_f} °F (${m.dewpt_c} °C) at ${t(m.observed_at)}` });
    if (v === "wind" && m.wind_kt != null) metar.push({ ms, v: m.wind_kt, title: `${m.report_type} wind ${m.wind_kt} kt at ${t(m.observed_at)}` });
    if (v === "wind" && m.gust_kt != null) gust.push({ ms, v: m.gust_kt, title: `${m.report_type} gust ${m.gust_kt} kt at ${t(m.observed_at)}` });
  }
  return { five, metar, gust };
} // prettier-ignore

function DayChart({ h, tz }: { h: HistoryResponse; tz: string }) {
  const [v, setV] = useState<Var>("temp");
  const [table, setTable] = useState(false);
  const start = Date.parse(h.day_start);
  const span = Date.parse(h.day_end) - start;
  const x = (ms: number) => X0 + ((ms - start) / span) * XW;
  const { five, metar, gust } = series(h, v, tz);
  const cliHigh = v === "temp" && h.cli.status === "ok" ? h.cli.max_f : null;
  const all = [...five, ...metar, ...gust].map((p) => p.v).concat(cliHigh != null ? [cliHigh] : []);
  const lo = all.length ? Math.floor(Math.min(...all)) - 2 : 0;
  const hi = all.length ? Math.ceil(Math.max(...all)) + 2 : 10;
  const y = (val: number) => 245 - ((val - lo) / Math.max(1, hi - lo)) * 215;
  const step = Math.max(1, Math.ceil((hi - lo) / 5));
  const grid: number[] = [];
  for (let g = Math.ceil(lo / step) * step; g <= hi; g += step) grid.push(g);
  const segs: Pt[][] = [];
  for (const p of five) {
    const last = segs.at(-1);
    if (last && p.ms - last.at(-1)!.ms <= GAP_5) last.push(p);
    else segs.push([p]);
  }
  const unit = v === "wind" ? " kt" : "°";
  const f = h.highest_five_minute;
  const ticks = [0, 3, 6, 9, 12, 15, 18, 21].map((k) => start + k * 3_600_000);
  const sumId = `day-sum-${h.station_id}`;
  const tab = (key: Var, label: string) => (
    <button type="button" key={key} aria-pressed={v === key} onClick={() => setV(key)} className={`min-h-9 rounded-[7px] px-3 text-[13px] font-medium ${v === key ? "bg-surface text-ink shadow-[0_1px_2px_rgba(16,26,28,.14)]" : "text-muted hover:text-ink"}`}>{label}</button>
  ); // prettier-ignore
  return (
    <section aria-labelledby="h-day" data-testid="history-chart" className="flex flex-col gap-3 rounded-[16px] border border-border bg-surface px-4 py-5 sm:px-[22px]">
      <div className="flex flex-wrap justify-between gap-2">
        <h3 id="h-day" className="font-display text-[19px] font-semibold">The day, reading by reading</h3>
        <div role="group" aria-label="Variable" className="flex rounded-[9px] bg-[#E7EAE6] p-[3px]">{tab("temp", "Temperature")}{tab("dewpt", "Dew point")}{tab("wind", "Wind")}</div>
      </div>
      {table ? <DayTable h={h} /> : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Day chart (scrolls sideways on small screens)">
          <svg viewBox="0 0 1200 280" width="100%" role="img" aria-labelledby={sumId} className="block min-w-[720px]">
            {grid.map((g) => (
              <g key={g}>
                <path d={`M${X0} ${y(g).toFixed(1)} H${X0 + XW}`} stroke="#ECEFEC" />
                <text x={48} y={y(g) + 4} textAnchor="end" fontFamily="JetBrains Mono" fontSize={11} fill="#56625F">{g}{unit}</text>
              </g>
            ))}
            {ticks.map((ms) => <text key={ms} x={x(ms)} y={268} textAnchor="middle" fontFamily="Inter" fontSize={10.5} fill="#56625F">{formatLocalTime(new Date(ms).toISOString(), tz).replace(":00", "")}</text>)}
            {segs.map((s, i) => <path key={i} data-testid="history-five-line" d={s.map((p, j) => `${j ? "L" : "M"}${x(p.ms).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ")} fill="none" stroke="#0A6E69" strokeWidth={2} />)}
            {metar.map((p) => <circle key={`m${p.ms}`} data-testid="history-metar-dot" cx={x(p.ms)} cy={y(p.v)} r={4} fill="#101A1C"><title>{p.title}</title></circle>)}
            {gust.map((p, i) => <path key={`g${i}`} d={`M${x(p.ms).toFixed(1)} ${(y(p.v) - 4).toFixed(1)} l4 7 h-8 Z`} fill="#7FB8B4"><title>{p.title}</title></path>)}
            {cliHigh != null ? (
              <g data-testid="history-cli-line">
                <path d={`M${X0} ${y(cliHigh).toFixed(1)} H${X0 + XW}`} stroke="#B2450D" strokeWidth={1.5} strokeDasharray="6 4" />
                <text x={X0 + XW} y={y(cliHigh) - 6} textAnchor="end" fontFamily="Inter" fontSize={11.5} fontWeight={600} fill="#8A3A0E">CLI high {cliHigh}° ({cliTime(h.cli.max_time_local, isDstDay(h))})</text>
              </g>
            ) : null}
            {v === "temp" && f ? <circle cx={x(Date.parse(f.observed_at))} cy={y(f.temp.f_exact)} r={6} fill="none" stroke="#B2450D" strokeWidth={2}><title>{spokenTemp("Highest 5-minute reading", f.temp, formatLocalTime(f.observed_at, tz))}</title></circle> : null}
            {!all.length ? <text x={608} y={140} textAnchor="middle" fontFamily="Inter" fontSize={13} fill="#56625F">No readings for this day</text> : null}
          </svg>
        </div>
      )}
      <div className="flex flex-wrap gap-x-[18px] gap-y-2 text-[12px] text-text-2">
        <span><span className="inline-block w-[18px] border-t-2 border-brand align-middle" /> 5-minute readings</span>
        <span>● hourly METAR (and SPECI)</span>
        {v === "temp" ? <><span><span className="inline-block w-[18px] border-t-2 border-dashed border-high align-middle" /> official CLI high</span><span>○ highest 5-minute reading</span></> : null}
        {v === "wind" ? <span>▼ gust</span> : null}
      </div>
      <p id={sumId} className="text-[13.5px] text-text-2" data-testid="history-summary">
        Summary: {daySummary(h)}{" "}
        <button type="button" className="text-brand underline" onClick={() => setTable((s) => !s)} data-testid="history-table-toggle">{table ? "Show as a chart" : "Show as a table"}</button>
      </p>
    </section>
  ); // prettier-ignore
}

function DayTable({ h }: { h: HistoryResponse }) {
  const rows = dayRows(h);
  return (
    <div className="max-h-[480px] overflow-auto rounded-[12px] border border-hairline" tabIndex={0} role="region" aria-label="Every reading of the day" data-testid="history-table">
      <table className="w-full border-collapse text-[13px]">
        <thead className="sticky top-0 bg-[#FAFBF9]">
          <tr className="text-left text-[11px] font-semibold tracking-[.04em] text-muted-2 uppercase">
            <th className="px-3 py-2.5">Time</th><th className="px-3 py-2.5">Source</th><th className="px-3 py-2.5">Temp</th><th className="px-3 py-2.5">Dew pt</th><th className="px-3 py-2.5">Wind</th><th className="px-3 py-2.5">Raw</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.time_utc}${r.source}`} className="border-t border-hairline">
              <td className="px-3 py-2 font-mono whitespace-nowrap">{r.time_local.slice(11)}</td>
              <td className="px-3 py-2">{r.source}</td>
              <td className="px-3 py-2 font-mono" title={r.temp_f_exact ? `${r.temp_f_exact} °F unrounded (${r.temp_c} °C)` : undefined}>{r.temp_f != null ? `${r.temp_f}°` : r.temp_c != null ? `${r.temp_c} °C` : "—"}</td>
              <td className="px-3 py-2 font-mono">{r.dewpoint_f != null ? `${r.dewpoint_f}°` : "—"}</td>
              <td className="px-3 py-2 font-mono whitespace-nowrap">{formatWind({ dir: r.wind_dir, kt: r.wind_kt, gust: r.gust_kt })}</td>
              <td className="px-3 py-2 font-mono text-[11.5px] text-muted">{r.raw || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- forecasts and reports

function Forecasts({ h, tz }: { h: HistoryResponse; tz: string }) {
  const cli = h.cli.status === "ok" ? h.cli.max_f : null;
  const none = !h.forecasts.length && !h.nbm;
  return (
    <section aria-labelledby="h-fc" data-testid="history-forecasts" className="flex flex-col gap-3 rounded-[16px] border border-border bg-surface px-4 py-5 sm:px-[22px]">
      <h3 id="h-fc" className="font-display text-[19px] font-semibold">What the forecasts said for this day</h3>
      {none ? (
        <p className="text-[13.5px] text-muted">No archived forecast for this day. The forecast archive is kept {h.retention.forecast_days} days and starts with our collection.</p>
      ) : (
        <div className="overflow-x-auto rounded-[12px] border border-hairline" tabIndex={0} role="region" aria-label="Forecasts for this day">
          <table className="w-full border-collapse text-[14px]">
            <thead className="bg-[#FAFBF9]">
              <tr className="text-left text-[11px] font-semibold tracking-[.04em] text-muted-2 uppercase"><th className="px-4 py-3">Forecast</th><th className="px-4 py-3">Said</th><th className="px-4 py-3">Issued</th><th className="px-4 py-3">Vs CLI high</th></tr>
            </thead>
            <tbody>
              {h.forecasts.map((f) => (
                <tr key={f.source} className="border-t border-hairline">
                  <td className="px-4 py-3 font-semibold">{f.label}</td>
                  <td className="px-4 py-3 font-mono">{f.value_f}°</td>
                  <td className="px-4 py-3 text-[12.5px] text-muted">{f.source === "nws" ? `${dateTime(f.issued_at, tz)} ${tzAbbrev(f.issued_at, tz)}` : `${formatZulu(f.issued_at).replace(":00", "")} run, ${dateTime(f.issued_at, tz).split(" ").slice(0, 2).join(" ")}`}</td>
                  <td className="px-4 py-3 font-mono font-semibold">{vsCli(f.value_f, cli)}</td>
                </tr>
              ))}
              {h.nbm ? (
                <tr className="border-t border-hairline" title={h.nbm.caveat}>
                  <td className="px-4 py-3 font-semibold">NBM most likely</td>
                  <td className="px-4 py-3 font-mono">{nbmText(h.nbm)}</td>
                  <td className="px-4 py-3 text-[12.5px] text-muted">{formatZulu(h.nbm.cycle_time).replace(":00", "")} run</td>
                  <td className="px-4 py-3 font-mono font-semibold">{nbmVsCli(h.nbm, cli)}</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
      <span className="text-[12px] text-muted">The last forecast issued before the day began (NWS: latest update before midnight). Daily highs as archived; NBM most likely is the daytime 12-hour max. History, not a prediction.</span>
    </section>
  ); // prettier-ignore
}

function Reports({ h, sid, tz }: { h: HistoryResponse; sid: string; tz: string }) {
  const metars = h.metars.filter((m) => m.report_type === "METAR").length;
  const specis = h.metars.length - metars;
  return (
    <section aria-labelledby="h-reports" data-testid="history-reports" className="flex flex-col gap-3 rounded-[16px] border border-border bg-surface px-4 py-5 sm:px-[22px]">
      <h3 id="h-reports" className="font-display text-[19px] font-semibold">Reports for this day</h3>
      <div className="flex flex-col text-[13.5px]">
        {h.products.map((p) => (
          <details key={`${p.product}${p.product_id}`} className="border-b border-hairline py-2">
            <summary className="flex cursor-pointer justify-between gap-2.5"><span><b className="font-mono">{p.product}</b> · {p.kind === "preliminary" ? "intraday" : p.kind === "so_far" ? "so far" : (p.kind ?? "—")}{p.is_correction ? " (correction)" : ""} · {p.issued_at ? dateTime(p.issued_at, tz) : "—"}</span><span className="text-brand underline">View text</span></summary>
            <pre className="mt-2 max-h-[320px] overflow-auto rounded-[8px] bg-[#F7F8F6] p-3 text-[11.5px] whitespace-pre-wrap">{p.raw_text ?? "—"}</pre>
          </details>
        ))}
        {!h.products.length ? <p className="border-b border-hairline py-2 text-muted">No CLI or DSM was received for this day.</p> : null}
        <details className="border-b border-hairline py-2" data-testid="history-metar-text">
          <summary className="flex cursor-pointer justify-between gap-2.5"><span><b className="font-mono">METAR</b> · {metars} routine + {specis} SPECI</span><span className="text-brand underline">View text</span></summary>
          <pre className="mt-2 max-h-[320px] overflow-auto rounded-[8px] bg-[#F7F8F6] p-3 text-[11.5px] whitespace-pre-wrap">{h.metars.map((m) => `${m.raw_text}${m.superseded ? "   (superseded by a correction)" : ""}`).join("\n") || "—"}</pre>
        </details>
      </div>
      <a href={`/api/premium/history/${sid}/${h.date}.csv`} download data-testid="history-csv" className="inline-flex min-h-[38px] items-center self-start rounded-[8px] border border-[#CFD5D1] bg-surface px-3.5 text-[13px] font-medium text-ink no-underline hover:border-brand">Download the day (CSV)</a>
      <span className="text-[12px] text-muted">Sources: METAR (NOAA Aviation Weather Center), 5-minute ASOS (FAA via NOAA MADIS), CLI (NWS){h.products.some((p) => p.product === "DSM") ? ", DSM (NWS / Iowa Environmental Mesonet)" : ""}.</span>
    </section>
  ); // prettier-ignore
}
