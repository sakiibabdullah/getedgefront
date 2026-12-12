"use client";

/**
 * v3 Phase 15: the station page's rain and snow section (design Rain.dc.html). Layout, copy and
 * colours from the design; every number from /api/premium/stations/{id}/precip and /radar.
 *
 * Free: the rain-market line (which station Kalshi uses, nothing about its rules) and the trace
 * note. Premium: today so far, month to date vs the CLI, the normal, snow, the day-by-day bars,
 * the radar loop and the snowfall table. Free and signed-out visitors get locked teasers and no
 * request to /api/premium/*.
 */
import Link from "next/link";

import { usePremiumData, usePremiumTier } from "@/lib/premium/client";
import type { Amount, PrecipResponse } from "@/lib/premium/types";
import { hhmmTo12h } from "@/lib/time";
import { dayBefore, monthTotal } from "@/lib/precip";
import { cityVenues } from "@/lib/venues";

import { TrialButton } from "../billing/TrialButton";
import { Skeleton, UpstreamDown } from "../states";
import { RadarLoop } from "./RadarLoop";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; // prettier-ignore
const BAR = "#1D4E89";
const POLL_MS = 5 * 60_000;

const md = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m! - 1]} ${d}`;
};
const inches = (a: Amount | null | undefined) => (!a ? "—" : a.shown === "missing" ? "M" : a.shown === "T" ? "T" : `${a.shown} in`); // prettier-ignore
const lstClock = (iso: string, off: number) => {
  const d = new Date(Date.parse(iso) + off * 60_000);
  return hhmmTo12h(`${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`); // prettier-ignore
};

export function RainSection(props: {
  stationId: string;
  city: string;
  tz: string;
  stdOffsetMin: number;
}) {
  const { pending, premium } = usePremiumTier();
  const res = usePremiumData<PrecipResponse>(`/api/premium/stations/${props.stationId}/precip`, premium, POLL_MS); // prettier-ignore
  const locked = !pending && (!premium || res.status === "forbidden");
  return (
    <section aria-labelledby="h-rain" data-testid="rain-section" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="h-rain" className="font-display text-[26px] font-bold tracking-[-0.02em]">Rain &amp; snow</h2>
        <span className="text-[14px] text-text-2">Precipitation from hourly METARs and the daily climate reports.</span>
      </div>
      <Market {...props} d={premium ? res.data : null} />
      {pending ? (
        <Skeleton className="h-[120px]" label="Loading rain" />
      ) : locked ? (
        <LockedCards />
      ) : !res.data ? (
        res.status === "error" ? <UpstreamDown what="Rain and snow" /> : <Skeleton className="h-[120px]" label="Loading rain" />
      ) : (
        <Cards d={res.data} off={props.stdOffsetMin} />
      )}
      <TraceNote />
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[1_1_400px] flex-col">
          {locked ? <Lock title="Rain tracking is Premium" body="Today so far, month to date vs the CLI, normals and the radar loop." h="h-[260px]" testId="rain-days" />
            : res.data ? <Days d={res.data} /> : <Skeleton className="h-[260px]" label="Loading rain by day" />}
        </div>
        <div className="flex min-w-0 flex-[1.25_1_480px] flex-col">
          {locked ? <Lock title="Radar is Premium" body="A one-hour radar loop around every station." h="h-[360px]" testId="radar" />
            : !pending ? (
              <Card title="Radar loop" sub={`Last hour around ${props.stationId}`} testId="radar">
                <RadarLoop stationId={props.stationId} tz={props.tz} />
                <p className="text-[12px] text-muted">Radar: NOAA nowCOAST, NEXRAD base reflectivity mosaic · 5-minute frames · a picture of rain, not an official measurement. No autoplay.</p>
              </Card>
            ) : <Skeleton className="h-[360px]" label="Loading radar" />}
        </div>
      </div>
      {locked ? <Lock title="Premium" body="Snowfall and depth from the daily climate reports." h="h-[200px]" testId="rain-snow" />
        : res.data ? <Snow d={res.data} /> : null}
    </section>
  ); // prettier-ignore
}

/** "Kalshi uses KNYC (Central Park)": the station only, never the market's rules (owner 2026-12-05). */
export function Market({ stationId, city, d }: { stationId: string; city: string; d: PrecipResponse | null }) {
  const k = cityVenues(city)?.kalshi_rain;
  if (!k) return null;
  const place = k.cli.replace(/\s*\(CLI\w+\)$/, "");
  const ours = k.station === stationId;
  const month = d ? monthTotal(d) : null;
  return (
    <section aria-label="Rain markets" data-testid="rain-market" className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-[14px] border border-border bg-surface px-5 py-3.5">
      <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">Rain markets</span>
      <span className="text-[14px]">
        {ours ? (
          <>Kalshi uses <b className="font-mono">{k.station}</b> ({place})</>
        ) : (
          <>Kalshi&apos;s {city} rain market uses <Link href={`/station/${k.station}`} className="font-mono font-bold">{k.station}</Link> ({place})</>
        )}
        {ours && d ? (
          <> · our reading: <b>{inches(d.today_metar.amount)} today</b>{month ? <>, <b>{month}</b> this month</> : null}</>
        ) : null}
      </span>
    </section>
  );
} // prettier-ignore

/** The Overview's one free line (owner 2026-12-10): which station Kalshi's rain market uses. */
export function RainMarketLine({ stationId, city }: { stationId: string; city: string }) {
  const k = cityVenues(city)?.kalshi_rain;
  if (!k) return null;
  const place = k.cli.replace(/\s*\(CLI\w+\)$/, "");
  return (
    <p data-testid="overview-rain-market" className="-mt-2 px-1 text-[13.5px] text-text-2">
      <span className="font-semibold">Rain markets:</span>{" "}
      {k.station === stationId ? (
        <>Kalshi uses <b className="font-mono">{k.station}</b> ({place})</>
      ) : (
        <>Kalshi&apos;s {city} rain market uses <Link href={`/station/${k.station}`} className="font-mono font-bold">{k.station}</Link> ({place})</>
      )}
      {" · "}<Link href={`/station/${stationId}/rain`}>Rain &amp; snow</Link>
    </p>
  );
} // prettier-ignore

function Stat({ label, value, sub, ok, testId }: { label: string; value: string; sub: React.ReactNode; ok?: boolean; testId: string }) {
  return (
    <div data-testid={testId} className="flex min-w-[180px] flex-1 flex-col gap-1 rounded-[14px] border border-border bg-surface px-[18px] py-4">
      <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">{label}</span>
      <span className="font-display text-[34px] font-semibold">{value}</span>
      <span className={`text-[12.5px] ${ok ? "font-semibold text-[#1A7F4B]" : "text-text-2"}`}>{sub}</span>
    </div>
  );
} // prettier-ignore

function Cards({ d, off }: { d: PrecipResponse; off: number }) {
  const month = MONTHS_LONG[Number(d.climate_date.slice(5, 7)) - 1]!;
  const t = d.today_metar;
  const m = d.month_precip;
  const total = monthTotal(d);
  const snowDays = d.days.filter((x) => x.snow && (x.snow.trace || (x.snow.inches ?? 0) > 0));
  const depth = [...d.days].reverse().find((x) => x.snow_depth)?.snow_depth ?? null;
  const first = d.climate_date.endsWith("-01");
  const behind = !first && m.through !== null && m.through !== dayBefore(d.climate_date);
  const mtdValue = total ?? (behind && !m.days_missing.length && m.ours.inches !== null ? inches(m.ours) : "M");
  const mtdSub = first
    ? "Today so far, from hourly reports"
    : m.through === null
      ? "No climate report for this month yet"
      : m.days_missing.length
        ? `Missing CLI days: ${m.days_missing.map(md).join(", ")}`
        : behind
          ? `CLI daily reports to ${md(m.through)}; ${md(dayBefore(d.climate_date))} not in yet`
          : m.matches === true
            ? `✓ matches CLI (${inches(m.cli)} to ${md(m.through)}) + today`
            : m.matches === false
              ? `CLI says ${inches(m.cli)} to ${md(m.through)}; the daily reports add up to ${inches(m.ours)}`
              : `CLI daily reports to ${md(m.through)} + today`; // prettier-ignore
  return (
    <div className="flex flex-wrap gap-3.5" data-testid="rain-cards">
      <Stat testId="rain-today" label="Today so far" value={inches(t.amount)}
        sub={t.last_at ? `Sum of hourly METAR groups · last ${lstClock(t.last_at, off)}` : "Sum of hourly METAR groups · none yet today"} />
      <Stat testId="rain-month" label={`${month} to date`} value={mtdValue} ok={total !== null && m.matches === true} sub={mtdSub} />
      <Stat testId="rain-normal" label="Normal to date" value={d.normal?.to_date_in != null ? `${d.normal.to_date_in.toFixed(2)} in` : "—"}
        sub={d.normal ? `1991–2020 · month normal ${d.normal.month_in?.toFixed(2) ?? "—"} in` : "No normals published for this station"} />
      <Stat testId="rain-snow-month" label={`Snow, ${month}`} value={d.month_snow_cli ? inches(d.month_snow_cli) : "—"}
        sub={<>{snowDays.length ? `${snowDays.map((x) => `${x.snow!.trace ? "Trace" : inches(x.snow)} on ${md(x.date)}`).slice(-2).join(", ")}` : "No snow reported"}{depth ? ` · depth ${depth.shown === "T" ? "T" : `${depth.shown} in`}` : ""}</>} />
    </div>
  );
} // prettier-ignore

export function TraceNote() {
  return (
    <div className="flex items-start gap-3 rounded-[10px] bg-[#EEF3F8] px-3.5 py-3 text-[13.5px] leading-normal text-[#173B63]" data-testid="rain-trace-note">
      <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden className="mt-0.5 flex-none"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" /><path d="M12 11 V17 M12 7.5 V8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      <span><b>Trace (T)</b> means rain or snow fell but less than 0.01 in. Reports write it as &quot;T&quot; and it counts as <b>0.00 in</b> in totals. &quot;M&quot; means missing, never zero. Today&apos;s figure is from hourly reports; the official daily total comes with the CLI.</span>
    </div>
  );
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

function Days({ d }: { d: PrecipResponse }) {
  const month = MONTHS_LONG[Number(d.climate_date.slice(5, 7)) - 1]!;
  const max = Math.max(0.1, ...d.days.map((x) => x.precip.inches ?? 0));
  const many = d.days.length > 10;
  const today = d.days[d.days.length - 1];
  const wet = d.days.filter((x) => (x.precip.inches ?? 0) > 0).length;
  const missing = d.days.filter((x) => x.precip.inches === null).length;
  return (
    <Card title={`${month}, day by day`} sub="Daily precipitation (inches)" testId="rain-days">
      <div className="flex items-end gap-1 px-1 pt-2" aria-hidden>
        {d.days.map((x, i) => {
          const isToday = i === d.days.length - 1;
          const v = x.precip.inches;
          const h = v === null ? 0 : x.precip.trace ? 2 : Math.round((v / max) * 140);
          const label = x.precip.shown === "missing" ? "M" : x.precip.shown;
          return (
            <div key={x.date} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
              {!many || v ? <span className="font-mono text-[11px] font-semibold">{label}{isToday ? "*" : ""}</span> : <span className="h-[16px]" />}
              <div className="flex h-[140px] w-full max-w-14 items-end">
                <span className="w-full rounded-t-[4px]" style={{ height: h, background: x.precip.trace ? "transparent" : BAR, outline: x.precip.trace ? `2px dashed ${BAR}` : undefined, opacity: isToday ? 0.6 : 1 }} />
              </div>
              {!many || i % 5 === 0 || isToday ? <span className="text-[11.5px] whitespace-nowrap text-text-2">{many ? Number(x.date.slice(8)) : md(x.date)}</span> : <span className="h-[17px]" />}
            </div>
          );
        })}
      </div>
      {/* sr-only on a wrapper: a table never shrinks below its rows, so on the table itself it stretched the page */}
      <div className="sr-only">
        <table>
          <caption>Daily precipitation, {month}</caption>
          <thead><tr><th scope="col">Day</th><th scope="col">Inches</th><th scope="col">Source</th></tr></thead>
          <tbody>
            {d.days.map((x, i) => (
              <tr key={x.date}><td>{md(x.date)}</td><td>{x.precip.shown}</td><td>{i === d.days.length - 1 ? "today so far, hourly reports" : x.final ? "climate report" : "no final report"}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[12.5px] text-text-2" data-testid="rain-days-summary">
        {wet} of {d.days.length} days with measurable rain or snow so far{missing ? `, ${missing} missing` : ""}. * Today so far, from hourly reports. Dashed outline = trace. Daily totals from the CLI{today ? `; ${md(today.date)} is not final` : ""}.
      </p>
    </Card>
  );
} // prettier-ignore

function Snow({ d }: { d: PrecipResponse }) {
  const month = MONTHS_LONG[Number(d.climate_date.slice(5, 7)) - 1]!;
  const today = d.days[d.days.length - 1];
  const yesterday = d.days[d.days.length - 2];
  const rows = d.days
    .slice(0, -1)
    .filter((x) => x === yesterday || (x.snow && (x.snow.trace || (x.snow.inches ?? 0) > 0)) || (x.snow_depth?.inches ?? 0) > 0)
    .reverse();
  const depth = (a: Amount | null) => (!a ? "—" : a.shown === "T" ? "T" : `${a.shown} in`);
  const snow = (a: Amount | null) => (!a ? "—" : a.shown === "T" ? "T" : a.shown === "missing" ? "M" : `${a.shown} in`);
  return (
    <Card title="Snowfall" sub="Daily snowfall and snow depth from the CLI" testId="rain-snow">
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Snowfall table">
        <table className="w-full border-collapse text-[14px]" data-testid="rain-snow-table">
          <caption className="sr-only">Daily snowfall and snow depth, {month}</caption>
          <thead>
            <tr className="text-left text-[11px] tracking-[0.04em] text-muted uppercase">
              {["Date", "Snowfall", "Snow depth"].map((h) => <th key={h} scope="col" className="border-b border-border bg-[#FAFBF9] px-4 py-3 font-semibold">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {today ? (
              <tr><th scope="row" className="border-b border-hairline px-4 py-2.5 text-left font-medium">{md(today.date)}</th><td className="border-b border-hairline px-4 py-2.5 font-mono">—</td><td className="border-b border-hairline px-4 py-2.5 font-mono">— <span className="font-sans text-[12.5px] text-muted">(not final)</span></td></tr>
            ) : null}
            {rows.map((x) => (
              <tr key={x.date}><th scope="row" className="border-b border-hairline px-4 py-2.5 text-left font-medium">{md(x.date)}</th><td className="border-b border-hairline px-4 py-2.5 font-mono">{snow(x.snow)}</td><td className="border-b border-hairline px-4 py-2.5 font-mono">{depth(x.snow_depth)}</td></tr>
            ))}
            <tr className="font-semibold"><th scope="row" className="px-4 py-2.5 text-left">{month} to date</th><td className="px-4 py-2.5 font-mono">{snow(d.month_snow_cli)}</td><td className="px-4 py-2.5" /></tr>
          </tbody>
        </table>
      </div>
    </Card>
  );
} // prettier-ignore

function Lock({ title, body, h, testId }: { title: string; body: string; h: string; testId: string }) {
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

function LockedCards() {
  return (
    <div className="flex flex-wrap gap-3.5" aria-hidden data-testid="rain-cards-locked">
      {["Today so far", "Month to date", "Normal to date", "Snow"].map((l) => (
        <div key={l} className="flex min-w-[180px] flex-1 flex-col gap-2 rounded-[14px] border border-border bg-surface px-[18px] py-4 opacity-60">
          <span className="h-3 w-20 rounded bg-[#E7EAE6]" />
          <span className="h-9 w-24 rounded bg-[#E7EAE6]" />
          <span className="h-3 w-40 rounded bg-[#E7EAE6]" />
        </div>
      ))}
    </div>
  );
} // prettier-ignore
