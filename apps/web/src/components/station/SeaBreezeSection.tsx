"use client";

/**
 * v3 Phase 16 (Premium): the sea-breeze panel of a coastal station (CONTEXT_v3 §4 phase 16),
 * in the style of the Rain and Forecast sections. Is the wind at the station coming off the water,
 * and how warm is the water nearby? Every number from /api/premium/stations/{id}/sea-breeze; only
 * stations in data/sea_breeze.json get the panel. Free and signed-out visitors get a locked teaser
 * and no request to /api/premium/*.
 *
 * "Off the water" = at least half of the 50 km upwind of the station is water on Natural Earth's
 * 1:10m coastline. It says where the air has come from, not whether a sea breeze has formed.
 */
import Link from "next/link";

import sea from "@/generated/sea-breeze.json";
import { compass } from "@/lib/buoys";
import { usePremiumData, usePremiumTier } from "@/lib/premium/client";
import { fetchOf, type Fetch, type SeaBreezeResponse, waterSectors } from "@/lib/sea-breeze";

import { TrialButton } from "../billing/TrialButton";
import { Skeleton, UpstreamDown } from "../states";

const POLL_MS = 5 * 60_000;
const COASTAL = sea.stations as Record<string, { kind: string }>;
export const FETCH_COLOR: Record<Fetch, string> = {
  water: "#1C6E9A",
  partly: "#86A9BE",
  land: "#A39A88",
};
const FETCH_TEXT: Record<Fetch, string> = {
  water: "Off the water",
  partly: "Partly over water",
  land: "From land",
};

const clock = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(
    new Date(iso),
  );
const zone = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" }).formatToParts(new Date(iso)).find((p) => p.type === "timeZoneName")?.value ?? ""; // prettier-ignore
const wind = (dir: number | null, kt: number | null) =>
  kt === null
    ? "—"
    : kt === 0
      ? "Calm"
      : dir === null
        ? `Variable ${kt} kt`
        : `${compass(dir)} ${kt} kt`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : "0"); // prettier-ignore

export function SeaBreezeSection({ stationId, tz }: { stationId: string; tz: string }) {
  const { pending, premium } = usePremiumTier();
  const res = usePremiumData<SeaBreezeResponse>(`/api/premium/stations/${stationId}/sea-breeze`, premium, POLL_MS); // prettier-ignore
  const locked = !pending && (!premium || res.status === "forbidden");
  const lake = COASTAL[stationId]?.kind === "lake";
  const water = lake ? "lake" : "sea";
  return (
    <section aria-labelledby="h-sea-breeze" data-testid="sea-breeze" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="h-sea-breeze" className="font-display text-[26px] font-bold tracking-[-0.02em]">{lake ? "Lake breeze" : "Sea breeze"}</h2>
        <span className="text-[14px] text-text-2">Is the wind at {stationId} coming off the {lake ? "lake" : "water"}, and how warm is the {water} nearby?</span>
      </div>
      {pending ? (
        <Skeleton className="h-[120px]" label="Loading sea breeze" />
      ) : locked ? (
        <Lock lake={lake} />
      ) : !res.data ? (
        res.status === "error" ? <UpstreamDown what="Sea breeze" /> : <Skeleton className="h-[120px]" label="Loading sea breeze" />
      ) : (
        <Panel d={res.data} tz={tz} lake={lake} />
      )}
    </section>
  ); // prettier-ignore
}

function Stat({ label, value, sub, color, testId }: { label: string; value: string; sub: React.ReactNode; color?: string; testId: string }) {
  return (
    <div data-testid={testId} className="flex min-w-[200px] flex-1 flex-col gap-1 rounded-[14px] border border-border bg-surface px-[18px] py-4">
      <span className="text-[11px] font-semibold tracking-[0.06em] text-muted uppercase">{label}</span>
      <span className="font-display text-[34px] font-semibold" style={color ? { color } : undefined}>{value}</span>
      <span className="text-[12.5px] text-text-2">{sub}</span>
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

function Panel({ d, tz, lake }: { d: SeaBreezeResponse; tz: string; lake: boolean }) {
  const w = d.water;
  const water = lake ? "Lake" : "Sea";
  const place = w.name.replace(/^\d+\s+-\s+/, "");
  const f = fetchOf(d.now?.share ?? null);
  const diff = d.now?.temp_f != null && w.sea_f !== null ? d.now.temp_f - w.sea_f : null;
  const nowSub = !d.now ? "No reading in the last 3 hours"
    : f ? <><b style={{ color: FETCH_COLOR[f] }}>{FETCH_TEXT[f]}</b> · {d.now.share}% of the {d.upwind_km} km upwind is water · {clock(d.now.time, tz)}</>
    : <>Calm or variable: no direction · {clock(d.now.time, tz)}</>; // prettier-ignore
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-3.5" data-testid="sea-breeze-cards">
        <Stat testId="sb-wind" label={`Wind at ${d.station_id}`} value={d.now ? wind(d.now.dir, d.now.kt) : "—"} color={f ? FETCH_COLOR[f] : undefined} sub={nowSub} />
        <Stat testId="sb-sea" label={`${water} temperature`} value={w.sea_f !== null ? `${w.sea_f}°F` : "—"}
          sub={!w.measures_sea ? `${place} doesn't measure water temperature` : w.sea_at ? `${place} · ${w.km} km ${w.compass} · ${clock(w.sea_at, tz)}` : `${place}: no reading in the last 3 hours`} />
        <Stat testId="sb-diff" label={`Air minus ${water.toLowerCase()}`} value={diff !== null ? `${signed(diff)}°F` : "—"}
          sub={diff !== null ? `${d.station_id} ${d.now!.temp_f}°F now, ${water.toLowerCase()} ${w.sea_f}°F` : `Needs both the air and the ${water.toLowerCase()} temperature`} />
        <Stat testId="sb-water-wind" label="Wind at the water" value={w.wind_kt !== null ? wind(w.wind_dir, w.wind_kt) : "—"}
          sub={w.wind_at ? `${place}${w.gust_kt !== null && w.wind_kt !== null && w.gust_kt > w.wind_kt ? ` · gusts ${w.gust_kt} kt` : ""} · ${clock(w.wind_at, tz)}` : `${place} reports no wind`} />
      </div>
      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col">
          <Card title="Which way is the water" sub={`Share of the ${d.upwind_km} km upwind that is water, by wind direction`} testId="sb-rose">
            <Rose d={d} />
          </Card>
        </div>
        <div className="flex min-w-0 flex-[2_1_520px] flex-col">
          <Card title="Wind direction, last 24 hours" sub={`At ${d.station_id}, coloured by where the wind came from`} testId="sb-chart">
            <WindChart d={d} tz={tz} />
          </Card>
        </div>
      </div>
      <p className="text-[12px] text-muted" data-testid="sb-source">
        {water} temperature and wind at the water: {d.sources.water}, {place}, {w.km} km {w.compass} of {d.station_id}, latest readings within 3 hours. Wind at {d.station_id}: {d.sources.station}.
        {" "}&quot;Off the water&quot; means at least half of the {d.upwind_km} km upwind is water on the {d.sources.coastline} map; it tells where the air came from, not whether a {lake ? "lake" : "sea"} breeze has formed.
      </p>
    </div>
  );
} // prettier-ignore

/** 36 wedges, darker where more of the upwind is water; the arrow shows the wind now. */
function Rose({ d }: { d: SeaBreezeResponse }) {
  const R = 92;
  const C = 110;
  const n = d.water_share.length;
  const step = 360 / n;
  const pt = (deg: number, r: number) => [C + r * Math.sin((deg * Math.PI) / 180), C - r * Math.cos((deg * Math.PI) / 180)] as const; // prettier-ignore
  const sectors = waterSectors(d.water_share);
  const now = d.now && d.now.dir !== null && d.now.kt ? d.now : null;
  return (
    <div className="flex flex-col items-center gap-3">
      <svg viewBox="0 0 220 220" width="220" height="220" role="img" aria-label={`Wind directions with at least half of the ${d.upwind_km} km upwind over water: ${sectors || "none"}.${now ? ` Wind now from ${compass(now.dir!)}.` : ""}`}>
        {d.water_share.map((v, k) => {
          const a = k * step - step / 2;
          const b = a + step;
          const [x1, y1] = pt(a, R);
          const [x2, y2] = pt(b, R);
          const ff = fetchOf(v)!;
          return <path key={k} d={`M${C},${C} L${x1},${y1} A${R},${R} 0 0 1 ${x2},${y2} Z`} fill={ff === "land" ? "#EEEAE2" : FETCH_COLOR[ff]} fillOpacity={ff === "land" ? 1 : 0.35 + (v / 100) * 0.65} stroke="#fff" strokeWidth="0.6" />;
        })}
        <circle cx={C} cy={C} r={R} fill="none" stroke="var(--color-border)" />
        {(["N", "E", "S", "W"] as const).map((l, i) => {
          const [x, y] = pt(i * 90, R + 11);
          return <text key={l} x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="600" fill="var(--color-muted)">{l}</text>;
        })}
        {now ? (() => {
          const [x0, y0] = pt(now.dir!, R - 6);
          const [x1, y1] = pt(now.dir!, 18);
          const ang = now.dir! + 180;
          return (
            <g data-testid="sb-rose-arrow">
              <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#1A1D1A" strokeWidth="3" strokeLinecap="round" />
              <path d="M0,-7 L6,5 L-6,5 Z" fill="#1A1D1A" transform={`translate(${x1},${y1}) rotate(${ang})`} />
            </g>
          );
        })() : null}
        <circle cx={C} cy={C} r="4" fill="#1A1D1A" />
      </svg>
      <p className="text-center text-[12.5px] text-text-2" data-testid="sb-rose-summary">
        {sectors ? <>Mostly water when the wind is from <b>{sectors}</b>.</> : "No direction is mostly water."}
        {now ? <> Arrow: wind now, from {compass(now.dir!)}.</> : null}
      </p>
      <Legend />
    </div>
  );
} // prettier-ignore

function Legend() {
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[12px] text-text-2">
      {(["water", "partly", "land"] as const).map((k) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-full" style={{ background: FETCH_COLOR[k] }} />
          {k === "water" ? "≥ 50% water" : k === "partly" ? "25–49%" : "< 25% (land)"}
        </span>
      ))}
    </div>
  );
} // prettier-ignore

function WindChart({ d, tz }: { d: SeaBreezeResponse; tz: string }) {
  const pts = d.wind.filter((r) => r.dir !== null && r.kt);
  const off = pts.filter((r) => fetchOf(r.share) === "water").length;
  // When the wind is off the water now: since when (the start of the current run).
  let since: string | null = null;
  for (let i = d.wind.length - 1; i >= 0; i--) {
    const r = d.wind[i]!;
    if (fetchOf(r.share) !== "water") break;
    since = r.time;
  }
  if (!pts.length) return <p className="text-[13px] text-text-2">No wind direction reported in the last 24 hours.</p>;
  const all = since !== null && since === d.wind[0]?.time;
  return (
    <>
      {/* Phone and desktop get their own drawing so the labels stay readable. */}
      <ChartSvg d={d} tz={tz} pts={pts} W={340} H={200} every={12} className="w-full sm:hidden" />
      <ChartSvg d={d} tz={tz} pts={pts} W={640} H={230} every={6} className="hidden w-full sm:block" />
      <Legend />
      <p className="text-[12.5px] text-text-2" data-testid="sb-chart-summary">
        Off the water in {off} of {pts.length} readings{all ? ", the whole 24 hours" : since ? `; continuously since ${clock(since, tz)} ${zone(since, tz)}` : ""}. Shaded: directions with at least half of the upwind over water. Calm and variable readings aren&apos;t plotted.
      </p>
      {/* sr-only on a wrapper: a table never shrinks below its rows, so on the table itself it stretched the page */}
      <div className="sr-only">
        <table>
          <caption>Wind at {d.station_id}, last 24 hours</caption>
          <thead><tr><th scope="col">Time</th><th scope="col">Wind</th><th scope="col">Upwind water</th></tr></thead>
          <tbody>
            {d.wind.map((r) => <tr key={r.time}><td>{clock(r.time, tz)}</td><td>{wind(r.dir, r.kt)}</td><td>{r.share === null ? "—" : `${r.share}%`}</td></tr>)}
          </tbody>
        </table>
      </div>
    </>
  );
} // prettier-ignore

function ChartSvg({ d, tz, pts, W, H, every, className }: { d: SeaBreezeResponse; tz: string; pts: SeaBreezeResponse["wind"]; W: number; H: number; every: number; className: string }) {
  const L = 30, Rr = 12, T = 10, B = 28; // prettier-ignore
  const end = d.wind.length ? Date.parse(d.wind.at(-1)!.time) : 0;
  const start = end - 24 * 3600_000;
  const x = (iso: string) => L + ((Date.parse(iso) - start) / (24 * 3600_000)) * (W - L - Rr);
  const y = (deg: number) => T + (1 - deg / 360) * (H - T - B);
  const step = d.step_deg;
  const bands = d.water_share.map((v, k) => ({ v, k })).filter(({ v }) => v >= 50);
  const ticks: number[] = [];
  if (end) {
    const first = new Date(start);
    first.setUTCMinutes(0, 0, 0);
    for (let t = first.getTime(); t <= end; t += 3600_000) {
      const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hourCycle: "h23" }).format(new Date(t)));
      if (t >= start && h % every === 0) ticks.push(t);
    }
  }
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} aria-hidden>
        {bands.map(({ k }) => <rect key={k} x={L} width={W - L - Rr} y={y(Math.min(360, k * step + step / 2))} height={y(Math.max(0, k * step - step / 2)) - y(Math.min(360, k * step + step / 2))} fill="#1C6E9A" fillOpacity="0.08" />)}
        {bands.some(({ k }) => k === 0) ? <rect x={L} width={W - L - Rr} y={y(360)} height={y(360 - step / 2) - y(360)} fill="#1C6E9A" fillOpacity="0.08" /> : null}
        {[0, 90, 180, 270, 360].map((v, i) => (
          <g key={v}>
            <line x1={L} x2={W - Rr} y1={y(v)} y2={y(v)} stroke="var(--color-hairline)" />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-muted)">{["N", "E", "S", "W", "N"][i]}</text>
          </g>
        ))}
        {ticks.map((t) => (
          <text key={t} x={x(new Date(t).toISOString())} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--color-muted)">{clock(new Date(t).toISOString(), tz)}</text>
        ))}
        {pts.map((r) => {
          const ff = fetchOf(r.share) ?? "land";
          return <circle key={r.time} cx={x(r.time)} cy={y(r.dir!)} r={pts.length > 60 ? 2.6 : 3.6} fill={FETCH_COLOR[ff]} />;
        })}
    </svg>
  );
} // prettier-ignore

function Lock({ lake }: { lake: boolean }) {
  return (
    <div className="relative" data-testid="sea-breeze-locked">
      <div aria-hidden className="h-[260px] rounded-[14px] border border-border bg-surface p-5 opacity-60"><div className="h-full rounded-[10px] bg-[#E7EAE6]" /></div>
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 rounded-[14px] bg-[rgba(244,245,242,.9)] p-6 text-center">
        <span className="font-display text-lg font-semibold">{lake ? "Lake breeze" : "Sea breeze"} is Premium</span>
        <span className="max-w-md text-[14px] text-text-2">Whether the wind is coming off the {lake ? "lake" : "water"}, the {lake ? "lake" : "sea"} temperature nearby and the last 24 hours of wind.</span>
        <TrialButton />
        <Link href="/pricing" className="text-[13px]">See what Premium includes</Link>
      </div>
    </div>
  );
} // prettier-ignore
