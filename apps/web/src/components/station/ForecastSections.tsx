"use client";

/**
 * v3 Phase 14 (Premium): the station page's forecast sections (design Forecast.dc.html): NBM
 * range chances, how much higher it can get today, NWS forecast changes and model accuracy.
 * Layout, copy and colours from the design; every number from /api/premium/stations/{id}/forecast.
 *
 * Model guidance and history only: never a forecast of ours or a recommendation. Each chart has
 * a text summary or a table. Free and signed-out visitors get locked teasers (grey placeholders,
 * no request to /api/premium/*).
 */
import Link from "next/link";
import { useState } from "react";

import { BRAND_NAME } from "@/lib/brand";
import { usePremiumData, usePremiumTier } from "@/lib/premium/client";
import type {
  AccuracyResponse,
  EvolutionResponse,
  NbmRangesResponse,
  RiseResponse,
  Score,
} from "@/lib/premium/types";
import { hhmmTo12h } from "@/lib/time";

import { TrialButton } from "../billing/TrialButton";
import { Skeleton, UpstreamDown } from "../states";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; // prettier-ignore
const C = { teal: "#0A6E69", track: "#ECEFEC", grid: "#ECEFEC", axis: "#56625F", ink: "#101A1C", hi: "#B2450D", hiText: "#8A3A0E", band80: "#F0C9A8", band50: "#D9894F" }; // prettier-ignore
const POLL_MS = 5 * 60_000;

/** Display names and order (design): model accuracy rows. */
const MODEL_ORDER: [string, string][] = [
  ["nbm", "NBM"],
  ["hrrr", "HRRR"],
  ["gfs", "GFS"],
  ["gfs_mos", "GFS MOS (MAV)"],
  ["lamp", "LAMP"],
  ["ifs", "ECMWF IFS"],
  ["aifs", "ECMWF AIFS"],
  ["nws", "NWS forecast"],
  ["pfm", "NWS point forecast (PFM)"],
];

type Kind = "high" | "low";

const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m! - 1]} ${d}`;
};
const signed = (n: number) => (n > 0 ? `+${n.toFixed(1)}°` : n < 0 ? `−${Math.abs(n).toFixed(1)}°` : "0.0°"); // prettier-ignore
const lstMinutes = (ms: number, off: number) => {
  const d = new Date(ms + off * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; // prettier-ignore
/** Clock time of an instant in local standard time ("1:50 PM"). */
const lstClock = (iso: string, off: number) => hhmmTo12h(hhmm(lstMinutes(Date.parse(iso), off)));
/** "3 PM" for an on-the-hour time, else "3:10 PM". */
const shortClock = (iso: string, off: number) => lstClock(iso, off).replace(":00 ", " ");
const runLabel = (iso: string | null) => (iso ? `${new Date(iso).toISOString().slice(11, 13)}Z run` : "no run yet"); // prettier-ignore
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
const hourWord = (s: string) => hhmmTo12h(s).replace(":00 ", " ");

export function ForecastSections(props: { stationId: string; stdOffsetMin: number; zone: string }) {
  const { pending, premium } = usePremiumTier();
  return (
    <section aria-labelledby="h-forecasts" data-testid="forecast-sections" className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 id="h-forecasts" className="font-display text-[26px] font-bold tracking-[-0.02em]">Forecasts</h2>
        <span className="text-[14px] text-text-2">Data from NOAA models and the NWS. Not trading advice.</span>
      </div>
      {pending ? (
        <Skeleton className="h-[420px]" label="Loading forecasts" />
      ) : !premium ? (
        <LockedForecasts />
      ) : (
        <PremiumForecasts {...props} />
      )}
    </section>
  ); // prettier-ignore
}

function PremiumForecasts({
  stationId,
  stdOffsetMin,
  zone,
}: {
  stationId: string;
  stdOffsetMin: number;
  zone: string;
}) {
  const base = `/api/premium/stations/${stationId}/forecast`;
  const ranges = usePremiumData<NbmRangesResponse>(`${base}/ranges`, true, POLL_MS);
  const rise = usePremiumData<RiseResponse>(`${base}/rise`, true, POLL_MS);
  const evo = usePremiumData<EvolutionResponse>(`${base}/evolution`, true, POLL_MS);
  const acc = usePremiumData<AccuracyResponse>(`${base}/accuracy`, true, 30 * 60_000);
  if ([ranges, rise, evo, acc].some((r) => r.status === "forbidden")) return <LockedForecasts />;
  return (
    <>
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[1_1_440px] flex-col">
          <Loaded what="Forecast ranges" s={ranges}>{(d) => <Ranges d={d} stationId={stationId} zone={zone} />}</Loaded>
        </div>
        <div className="flex min-w-0 flex-[1_1_440px] flex-col">
          <Loaded what="Rise left today" s={rise}>{(d) => <Rise d={d} stationId={stationId} off={stdOffsetMin} zone={zone} />}</Loaded>
        </div>
      </div>
      <Loaded what="NWS forecast changes" s={evo}>{(d) => <Evolution d={d} high={rise.data?.high_so_far_f ?? null} off={stdOffsetMin} zone={zone} />}</Loaded>
      <Loaded what="Model accuracy" s={acc}>{(d) => <Accuracy d={d} stationId={stationId} />}</Loaded>
    </>
  ); // prettier-ignore
}

function Loaded<T>({ what, s, children }: { what: string; s: { data: T | null; status: string }; children: (d: T) => React.ReactNode }) {
  if (s.data) return <>{children(s.data)}</>;
  if (s.status === "error") return <UpstreamDown what={what} />;
  return <Skeleton className="h-[300px]" label={`Loading ${what.toLowerCase()}`} />;
} // prettier-ignore

function Card({ title, sub, children, testId }: { title: string; sub: string; children: React.ReactNode; testId: string }) {
  const id = `h-${testId}`;
  return (
    <section aria-labelledby={id} data-testid={testId} className="flex min-w-0 flex-col gap-3.5 rounded-[14px] border border-border bg-surface px-5 py-5">
      <div className="flex flex-col gap-0.5">
        <h3 id={id} className="font-display text-[19px] font-semibold">{title}</h3>
        <span className="text-[13px] text-text-2">{sub}</span>
      </div>
      {children}
    </section>
  );
} // prettier-ignore

function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 self-start rounded-[10px] bg-[#EEF1EF] p-1">
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={`min-h-9 rounded-[7px] px-3 text-[13px] font-medium ${value === v ? "bg-surface text-ink shadow-sm" : "text-text-2 hover:text-ink"}`}>
          {text}
        </button>
      ))}
    </div>
  );
} // prettier-ignore

// ---------------------------------------------------------------- NBM range chances

function rangeLabel(lo: number | null, hi: number | null): string {
  if (lo === null && hi !== null) return `${hi}° or below`;
  if (hi === null && lo !== null) return `${lo}° or above`;
  return `${lo}–${hi}°`;
}

function Ranges({ d, stationId, zone }: { d: NbmRangesResponse; stationId: string; zone: string }) {
  const [kind, setKind] = useState<Kind>("high");
  const day = d.days.find((x) => x.kind === kind) ?? null;
  const today = d.days[0]?.date ?? null;
  const max = day ? Math.max(...day.chances.map((c) => c.percent), 1) : 1;
  const w = d.daytime_match?.window_local ?? null;
  const window = w ? (kind === "high" ? `${hourWord(w[0])}–${hourWord(w[1])}` : `${hourWord(w[1])}–${hourWord(w[0])}`) : null; // prettier-ignore
  const forDay = day && today && day.date !== today ? ` for ${md(day.date)}` : " for today";
  return (
    <Card title="Forecast ranges · NBM" sub={`Chance of each 2 °F range${forDay}, from NOAA's National Blend of Models`} testId="fc-ranges">
      <Tabs label="High or low" value={kind} options={[["high", "Daily high"], ["low", "Daily low"]]} onChange={setKind} />
      {!day ? (
        <p className="text-[13.5px] text-text-2">No NBM {kind === "high" ? "daytime high" : "overnight low"} for today or tomorrow yet.</p>
      ) : (
        <>
          <ul className="flex flex-col gap-1.5" aria-label={`NBM chance of each range, daily ${kind}`} data-testid="fc-ranges-list">
            {day.chances.map((c) => (
              <li key={`${c.lo}-${c.hi}`} className="grid grid-cols-[110px_minmax(0,1fr)_44px] items-center gap-3">
                <span className="font-mono text-[13px]">{rangeLabel(c.lo, c.hi)}</span>
                <span aria-hidden className="relative h-[22px] overflow-hidden rounded-[5px]" style={{ background: C.track }}>
                  <span className="absolute inset-y-0 left-0 rounded-[5px]" style={{ width: `${(c.percent / max) * 100}%`, background: C.teal }} />
                </span>
                <span className="text-right font-mono text-[13px] font-semibold">{c.percent}%</span>
              </li>
            ))}
          </ul>
          <p className="font-mono text-[12.5px] text-text-2">
            Percentiles: 10% {day.percentiles.p10}° · 25% {day.percentiles.p25}° · 50% {day.percentiles.p50}° · 75% {day.percentiles.p75}° · 90% {day.percentiles.p90}°
          </p>
        </>
      )}
      <p className="text-[12px] text-muted" data-testid="fc-ranges-note">
        NBM model probability, computed by {BRAND_NAME} from NBM&apos;s percentiles
        {day ? ` (${runLabel(day.cycle_time)})` : ""}.{" "}
        {kind === "high"
          ? `NBM's high is the daytime 12-hour maximum${window ? ` (${window} ${zone})` : ""}, not the midnight-to-midnight climate-day high.`
          : `NBM's low is the overnight 12-hour minimum${window ? ` (${window} ${zone})` : ""}, not the midnight-to-midnight climate-day low.`}
        {kind === "high" && d.daytime_match?.percent != null
          ? ` At ${stationId}, NBM's daytime max matched the CLI high on ${d.daytime_match.percent}% of the last 30 days (the CLI high was set inside the daytime window).`
          : ""}
      </p>
    </Card>
  );
} // prettier-ignore

// ---------------------------------------------------------------- rise left today

function Stat({ label, value, sub, testId }: { label: string; value: string; sub: string; testId: string }) {
  return (
    <div data-testid={testId} className="flex min-w-[120px] flex-1 flex-col gap-1 rounded-[10px] bg-[#F7F8F6] px-3.5 py-3">
      <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">{label}</span>
      <span className="font-mono text-[26px] font-semibold">{value}</span>
      <span className="text-[12px] text-text-2">{sub}</span>
    </div>
  );
} // prettier-ignore

function Rise({ d, stationId, off, zone }: { d: RiseResponse; stationId: string; off: number; zone: string }) {
  const tt = d.typical_high_time;
  const month = MONTHS_LONG[tt.month - 1]!;
  const now = lstMinutes(Date.parse(d.generated_at), off); // the server's time of this answer
  const pct = (m: number) => `${((m / 1440) * 100).toFixed(1)}%`;
  const band = (r: [string, string] | null) => (r ? { left: pct(toMin(r[0])), width: pct(Math.max(toMin(r[1]) - toMin(r[0]), 6)) } : null); // prettier-ignore
  const b50 = band(tt.range_local);
  const b80 = band(tt.range80_local);
  const so = d.high_so_far_f;
  return (
    <Card title="How much higher can it get today?" sub="Today's high so far next to what the models show for the rest of the day" testId="fc-rise">
      <div className="flex flex-wrap gap-2.5">
        <Stat testId="fc-rise-sofar" label="High so far" value={so === null ? "—" : `${Math.round(so)}°`}
          sub={d.high_so_far_at && d.high_so_far_exact_f !== null ? `${lstClock(d.high_so_far_at, off)} · ${d.high_so_far_exact_f.toFixed(1)} °F unrounded` : "No reading yet today"} />
        {(["hrrr", "nbm"] as const).map((src) => {
          const s = d.sources.find((x) => x.source === src);
          const label = src === "hrrr" ? "HRRR · rest of today" : "NBM hourly · rest of today";
          return (
            <Stat key={src} testId={`fc-rise-${src}`} label={label}
              value={s?.max_remaining_f != null ? `${Math.round(s.max_remaining_f)}°` : "—"}
              sub={s?.max_remaining_f != null && s.at ? `peak ${shortClock(s.at, off)} · ${runLabel(s.run_time)}` : s?.run_time ? `Nothing left of today in the ${runLabel(s.run_time)}` : `No ${src === "hrrr" ? "HRRR" : "NBM"} run yet`} />
          );
        })}
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-[13px] font-semibold">When {stationId} usually sets its daily high in {month}</span>
        <div className="relative h-[34px] rounded-[8px]" style={{ background: C.track }} aria-hidden>
          {b80 ? <span className="absolute inset-y-0 rounded-[6px]" style={{ ...b80, background: C.band80 }} /> : null}
          {b50 ? <span className="absolute inset-y-0 rounded-[6px]" style={{ ...b50, background: C.band50 }} /> : null}
          <span className="absolute -top-1 -bottom-1 w-[3px] rounded-[2px]" style={{ left: pct(now), background: C.ink }} />
        </div>
        <div aria-hidden className="flex justify-between font-mono text-[11px] text-muted">
          <span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>12 AM</span>
        </div>
        <p className="text-[12.5px] text-text-2" data-testid="fc-rise-summary">
          Now <b>{hhmmTo12h(hhmm(now))}</b> {zone} (black line).{" "}
          {tt.range_local && tt.range80_local ? (
            <>
              Half of {month} highs came between <b>{hourWord(tt.range_local[0])} and {hourWord(tt.range_local[1])}</b> (dark), 80% between {hourWord(tt.range80_local[0])} and {hourWord(tt.range80_local[1])} (light).
              {tt.before_sunrise_percent !== null ? ` ${tt.before_sunrise_percent}% came before sunrise.` : ""} From {tt.days} {month} days of NWS climate reports, local standard time.
            </>
          ) : (
            <>Not enough {month} climate reports yet ({tt.days} of 7 days).</>
          )}
        </p>
      </div>
      <p className="text-[12px] text-muted">Model guidance: the highest value each model still has for today. Not a forecast by {BRAND_NAME}.</p>
    </Card>
  );
} // prettier-ignore

// ---------------------------------------------------------------- NWS forecast changes

function ago(ms: number): string {
  const h = Math.round(ms / 3600_000);
  if (h < 1) return "less than an hour ago";
  if (h < 36) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} days ago`;
}

function Evolution({ d, high, off, zone }: { d: EvolutionResponse; high: number | null; off: number; zone: string }) {
  const [table, setTable] = useState(false);
  const day = d.days.find((x) => x.kind === "high") ?? null;
  const pts = day?.points ?? [];
  const W = 1200, H = 230, L = 60, R = 1140, T = 20, B = 200; // prettier-ignore
  const vals = [...pts.map((p) => p.value_f), ...(high !== null ? [high] : [])];
  const lo = vals.length ? Math.floor(Math.min(...vals) / 2) * 2 - 2 : 0;
  const hi = vals.length ? Math.ceil(Math.max(...vals) / 2) * 2 + 2 : 1;
  const x = (i: number) => (pts.length < 2 ? (L + R) / 2 : L + (i * (R - L)) / (pts.length - 1));
  const y = (v: number) => B - ((v - lo) * (B - T)) / (hi - lo || 1);
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += 2) ticks.push(v);
  const first = pts[0], last = pts[pts.length - 1]; // prettier-ignore
  const change = first && last ? Math.round(last.value_f - first.value_f) : 0;
  const when = (iso: string) => {
    const ms = Date.parse(iso) + off * 60_000;
    const dd = new Date(ms);
    return `${MONTHS[dd.getUTCMonth()]} ${dd.getUTCDate()} ${shortClock(iso, off)}`;
  };
  const summary = !day || !first || !last
    ? "No NWS forecast high for today has been archived yet."
    : pts.length === 1
      ? `The NWS forecast high for today (${md(day.date)}) is ${Math.round(first.value_f)}° (issued ${when(first.issued_at)} ${zone}); no later update yet.`
      : `The NWS forecast high for today (${md(day.date)}) went from ${Math.round(first.value_f)}° ${ago(Date.parse(d.generated_at) - Date.parse(first.issued_at))} to ${Math.round(last.value_f)}° in the latest update (${lstClock(last.issued_at, off)} ${zone}), ${change === 0 ? "unchanged" : `${change > 0 ? "up" : "down"} ${Math.abs(change)}°`} over ${pts.length} updates.`; // prettier-ignore
  let path = "";
  pts.forEach((p, i) => {
    path += i === 0 ? `M${x(0).toFixed(1)} ${y(p.value_f).toFixed(1)}` : ` H${x(i).toFixed(1)} V${y(p.value_f).toFixed(1)}`;
  });
  return (
    <Card title="NWS forecast changes" sub="How the NWS forecast high for today changed with each update" testId="fc-evolution">
      {pts.length && !table ? (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-labelledby="evo-sum" className="block">
          {ticks.map((v) => (
            <g key={v}>
              <path d={`M${L} ${y(v)} H${R}`} stroke={C.grid} />
              <text x={L - 10} y={y(v) + 4} textAnchor="end" className="font-mono" fontSize="11" fill={C.axis}>{v}°</text>
            </g>
          ))}
          {high !== null ? (
            <>
              <path d={`M${L} ${y(high)} H${R}`} stroke={C.hi} strokeWidth="1.5" strokeDasharray="5 4" />
              <text x={R} y={y(high) + 16} textAnchor="end" fontSize="11.5" fontWeight="600" fill={C.hiText}>High so far {Math.round(high)}°</text>
            </>
          ) : null}
          <path d={path} fill="none" stroke={C.teal} strokeWidth="2.5" />
          {pts.map((p, i) => (
            <g key={p.issued_at}>
              <circle cx={x(i)} cy={y(p.value_f)} r="4.5" fill={C.teal} />
              <text x={x(i)} y={y(p.value_f) - 10} textAnchor="middle" className="font-mono" fontSize="11.5" fontWeight="600" fill={C.ink}>{Math.round(p.value_f)}°</text>
              {pts.length <= 12 || i % Math.ceil(pts.length / 10) === 0 ? (
                <text x={x(i)} y={H - 12} textAnchor="middle" fontSize="10.5" fill={C.axis}>{when(p.issued_at)}</text>
              ) : null}
            </g>
          ))}
        </svg>
      ) : null}
      {pts.length && table ? (
        <table className="w-full border-collapse text-[14px]" data-testid="fc-evolution-table">
          <caption className="sr-only">NWS forecast high for today, each update</caption>
          <thead><tr className="text-left text-[11px] tracking-[0.04em] text-muted uppercase"><th className="border-b border-border px-4 py-3">Issued ({zone})</th><th className="border-b border-border px-4 py-3">Forecast high</th></tr></thead>
          <tbody>
            {pts.map((p) => (
              <tr key={p.issued_at}><td className="border-b border-hairline px-4 py-2.5">{when(p.issued_at)}</td><td className="border-b border-hairline px-4 py-2.5 font-mono">{Math.round(p.value_f)}°</td></tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <p id="evo-sum" className="text-[13px] text-text-2" data-testid="fc-evolution-summary">Summary: {summary.charAt(0).toLowerCase() + summary.slice(1)}</p>
      {pts.length ? (
        <button type="button" onClick={() => setTable((v) => !v)} aria-pressed={table} className="min-h-9 self-start rounded-[8px] border border-[#CFD5D1] bg-surface px-3.5 text-[13px] font-medium hover:bg-[#F7F8F6]">
          {table ? "Show as a chart" : "Show as a table"}
        </button>
      ) : null}
    </Card>
  );
} // prettier-ignore

// ---------------------------------------------------------------- model accuracy

function Accuracy({ d, stationId }: { d: AccuracyResponse; stationId: string }) {
  const [kind, setKind] = useState<Kind>("high");
  const [win, setWin] = useState<"30" | "90">("30");
  const rows = MODEL_ORDER.map(([src, label]) => {
    const r = d.rows.find((x) => x.source === src && x.lead_days === 1 && x.kind === kind);
    return r ? { label, s: (win === "30" ? r.last30 : r.last90) as Score } : null;
  }).filter((r): r is { label: string; s: Score } => r !== null);
  const fmt = (v: number | null, f: (n: number) => string) => (v === null ? "—" : f(v));
  return (
    <Card title={`Model accuracy at ${stationId}`} sub={`How close each model's next-day ${kind} has been to the official CLI ${kind}`} testId="fc-accuracy">
      <div className="flex flex-wrap gap-3">
        <Tabs label="High or low" value={kind} options={[["high", "Daily high, next day"], ["low", "Daily low, next day"]]} onChange={setKind} />
        <Tabs label="Window" value={win} options={[["30", "30 days"], ["90", "90 days"]]} onChange={setWin} />
      </div>
      {rows.length === 0 ? (
        <p className="text-[13.5px] text-text-2">No forecasts have been checked against the climate report yet.</p>
      ) : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Model accuracy table">
          <table className="w-full border-collapse text-[14px]" data-testid="fc-accuracy-table">
            <caption className="sr-only">Model accuracy for the next-day {kind} at {stationId}, last {win} days</caption>
            <thead>
              <tr className="text-left text-[11px] tracking-[0.04em] text-muted uppercase">
                {["Model", "Days", "Average error (bias)", "Typical miss", "Within ±2 °F"].map((h) => (
                  <th key={h} scope="col" className="border-b border-border bg-[#FAFBF9] px-4 py-3 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ label, s }) => (
                <tr key={label}>
                  <th scope="row" className="border-b border-hairline px-4 py-2.5 text-left font-medium">{label}</th>
                  <td className="border-b border-hairline px-4 py-2.5 font-mono">{s.days}</td>
                  <td className="border-b border-hairline px-4 py-2.5 font-mono">{fmt(s.bias, signed)}</td>
                  <td className="border-b border-hairline px-4 py-2.5 font-mono">{fmt(s.mae, (n) => `${n.toFixed(1)}°`)}</td>
                  <td className="border-b border-hairline px-4 py-2.5 font-mono">{fmt(s.within2, (n) => `${n}%`)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[12px] text-muted" data-testid="fc-accuracy-note">
        Compared with the final CLI {kind}. Bias: + means the model ran warm. Typical miss = mean absolute error. Figures need {d.min_days} days; until then only the day count shows.
        {rows.some((r) => r.label === "ECMWF AIFS") ? " AIFS reports every 6 hours, so it often misses the peak and reads low." : ""} Past accuracy doesn&apos;t predict the next forecast.
      </p>
    </Card>
  );
} // prettier-ignore

// ---------------------------------------------------------------- locked teasers

const LOCKS: { testId: string; title: string; body: string; h: string }[] = [
  { testId: "fc-ranges", title: "Forecast ranges are Premium", body: "NBM's chance for each 2 °F range, plus model accuracy and how much higher it can get today.", h: "h-[340px]" },
  { testId: "fc-rise", title: "Premium", body: "Rise left today: high so far vs HRRR and NBM, plus the usual time of the high.", h: "h-[340px]" },
  { testId: "fc-evolution", title: "Premium", body: "See every NWS forecast update for today.", h: "h-[260px]" },
  { testId: "fc-accuracy", title: "Premium", body: "Which model has been closest at this station, over 30 and 90 days.", h: "h-[300px]" },
]; // prettier-ignore

function Lock({ testId, title, body, h }: (typeof LOCKS)[number]) {
  return (
    <div className="relative" data-testid={`${testId}-locked`}>
      <div aria-hidden className={`${h} rounded-[14px] border border-border bg-surface p-5 opacity-60`}><div className="h-full rounded-[10px] bg-[#E7EAE6]" /></div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-[14px] bg-[rgba(244,245,242,.9)] p-6 text-center">
        <span className="font-display text-lg font-semibold">{title}</span>
        <span className="max-w-md text-[14px] text-text-2">{body}</span>
        <TrialButton />
        <Link href="/pricing" className="text-[13px]">See what Premium includes</Link>
      </div>
    </div>
  );
} // prettier-ignore

function LockedForecasts() {
  return (
    <div className="flex flex-col gap-6" data-testid="forecast-locked">
      <div className="flex flex-wrap gap-6">
        <div className="min-w-0 flex-[1_1_440px]"><Lock {...LOCKS[0]!} /></div>
        <div className="min-w-0 flex-[1_1_440px]"><Lock {...LOCKS[1]!} /></div>
      </div>
      <Lock {...LOCKS[2]!} />
      <Lock {...LOCKS[3]!} />
    </div>
  );
} // prettier-ignore
