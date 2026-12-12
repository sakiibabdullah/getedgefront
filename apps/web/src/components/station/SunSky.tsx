"use client";

/**
 * v4 Part B, "Sun & sky today" (owner 2026-12-12, design design/v4/SunSky.dc.html), on the
 * Overview under the top cards. Free: sun times, daylight left and sun height (NOAA equations in
 * lib/sun.ts, computed here), and the timeline's sun band. Premium adds the sky now, NBM cloud for
 * the rest of the day, and the timeline's sky row, temperatures and usual-high band, from
 * /api/premium/stations/{id}/sky. Free visitors never request it.
 */
import { TrialButton } from "@/components/billing/TrialButton";
import { Skeleton } from "@/components/states";
import { useNow } from "@/lib/hooks";
import { usePremiumData, usePremiumTier } from "@/lib/premium/client";
import type { SkyResponse } from "@/lib/premium/types";
import {
  COVER_ALPHA,
  COVER_TEXT,
  DAY,
  HOUR,
  climateDay,
  pctAlpha,
  summary,
  type SunNow,
  sunNow,
  t,
} from "@/lib/sky";
import { durationText, sunElevation } from "@/lib/sun";
import { spokenTemp } from "@/lib/temp";
import { formatZulu, tzAbbrev } from "@/lib/time";

export interface SunSkyProps {
  stationId: string;
  tz: string;
  lat: number | null;
  lon: number | null;
  stdOffsetMin: number;
}

const X0 = 60;
const XW = 1100;
const GAP_MS = 90 * 60_000; // a longer gap between reports breaks the line (no drawn-in values)

export function SunSky({ stationId, tz, lat, lon, stdOffsetMin }: SunSkyProps) {
  const now = useNow(60_000);
  const { pending, premium } = usePremiumTier();
  const res = usePremiumData<SkyResponse>(`/api/premium/stations/${stationId}/sky`, premium);
  if (lat === null || lon === null) return null; // no position: no sun times (never guessed)
  if (now === null || pending)
    return <Skeleton className="h-[520px]" label="Loading sun and sky" />;
  const sky = premium && res.status !== "forbidden" ? res.data : null;
  const locked = !premium || res.status === "forbidden";
  const s = sunNow(lat, lon, now, stdOffsetMin);
  const day = climateDay(now, stdOffsetMin);
  const elev = sunElevation(lat, lon, now);
  const sumId = `sun-sum-${stationId}`;
  return (
    <section aria-labelledby="h-sunsky" data-testid="sun-sky" className="flex flex-col gap-3.5 rounded-[16px] border border-border bg-surface px-4 py-5 sm:px-[22px]">
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 id="h-sunsky" className="font-display text-[19px] font-semibold">Sun &amp; sky today · {stationId}</h2>
          <span className="text-[13px] text-muted">Daylight, cloud cover and temperature through the climate day</span>
        </div>
        <span className="self-start rounded-full bg-brand-tint px-[9px] py-1 text-[11px] font-semibold tracking-[.04em] text-brand-hover">FREE: sun times · PREMIUM: sky &amp; timeline</span>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <DaylightTile s={s} tz={tz} now={now} />
        <Tile testId="sun-height" label="Sun height now" value={`${elev < 0 ? "−" : ""}${Math.abs(Math.round(elev))}°`}
          sub={`${elev < 0 ? "below the horizon · " : ""}peak today ${Math.round(s.day.peakElevation)}°${s.day.solarNoon !== null ? ` at ${t(s.day.solarNoon, tz)}` : ""}`} />
        {locked ? (
          <>
            <LockedTile label="Sky now" sub="Latest METAR cloud cover" testId="sky-now" />
            <LockedTile label="Clouds rest of day" sub="NBM hourly forecast" testId="clouds-rest" />
          </>
        ) : (
          <SkyTiles sky={sky} failed={res.status === "error" && !sky} tz={tz} />
        )}
      </div>
      <div className="relative">
        <div className="overflow-x-auto" data-testid="sun-timeline" tabIndex={0} role="region" aria-label="Sun and sky timeline (scrolls sideways on small screens)">
          <div className="min-w-[760px]">
            <Timeline s={s} start={day.start} now={now} tz={tz} lat={lat} lon={lon} sky={sky} sumId={sumId} />
          </div>
        </div>
        {locked ? (
          <div data-testid="sun-lock" className="absolute inset-x-0 top-[35.8%] bottom-0 flex flex-col items-center justify-center gap-2.5 rounded-[10px] bg-white/88 px-4 text-center">
            <span className="font-display text-[16px] font-semibold">Hour-by-hour sky and temperature are Premium</span>
            <TrialButton />
          </div>
        ) : res.status === "error" && !sky ? (
          <div className="absolute inset-x-0 top-[35.8%] bottom-0 flex items-center justify-center text-[13.5px] text-muted">
            Sky and temperature are unavailable right now.
          </div>
        ) : null}
      </div>
      <Legend />
      <p id={sumId} data-testid="sun-summary" className="text-[13.5px] text-text-2">
        Summary: {summary(stationId, s, tz, sky)}
      </p>
    </section>
  ); // prettier-ignore
}

function Tile({ label, value, sub, testId }: { label: string; value: string; sub: string; testId: string }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-0.5 rounded-[12px] bg-[#F7F8F6] px-3.5 py-3">
      <span className="text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase">{label}</span>
      <span className="font-display text-[22px] font-semibold sm:text-[24px]">{value}</span>
      <span className="text-[12px] text-muted">{sub}</span>
    </div>
  );
} // prettier-ignore

function LockedTile({ label, sub, testId }: { label: string; sub: string; testId: string }) {
  return (
    <div data-testid={testId} className="flex min-w-0 flex-col gap-0.5 rounded-[12px] border border-dashed border-[#F0D9BF] bg-[#FFF8F0] px-3.5 py-3">
      <span className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase">{label}</span>
        <span className="rounded-full bg-premium-bg px-1.5 py-0.5 text-[10px] font-semibold tracking-[.04em] text-premium-text">PREMIUM</span>
      </span>
      <span className="font-display text-[22px] font-semibold text-muted-2 sm:text-[24px]">Locked</span>
      <span className="text-[12px] text-muted">{sub}</span>
    </div>
  );
} // prettier-ignore

function DaylightTile({ s, tz, now }: { s: SunNow; tz: string; now: number }) {
  const { sunrise, sunset } = s.day;
  const zone = tzAbbrev(new Date(now).toISOString(), tz);
  if (sunrise === null || sunset === null) return <Tile testId="daylight-left" label="Daylight left" value="—" sub="No sunrise or sunset today" />;
  if (s.phase === "before") return <Tile testId="daylight-left" label="Daylight today" value={durationText(s.left!)} sub={`sunrise ${t(sunrise, tz)} · sunset ${t(sunset, tz)} ${zone}`} />;
  if (s.phase === "after") return <Tile testId="daylight-left" label="Daylight left" value="0 min" sub={`sunset was ${t(sunset, tz)} ${zone}`} />;
  return <Tile testId="daylight-left" label="Daylight left" value={durationText(s.left!)} sub={`sunset ${t(sunset, tz)} ${zone}`} />;
} // prettier-ignore

function SkyTiles({ sky, failed, tz }: { sky: SkyResponse | null; failed: boolean; tz: string }) {
  if (!sky) {
    const sub = failed ? "Unavailable right now" : "Loading";
    return (
      <>
        <Tile testId="sky-now" label="Sky now" value="—" sub={sub} />
        <Tile testId="clouds-rest" label="Clouds rest of day" value="—" sub={sub} />
      </>
    );
  }
  const n = sky.sky_now;
  const r = sky.nbm_rest_of_day;
  return (
    <>
      <Tile testId="sky-now" label="Sky now" value={n ? COVER_TEXT[n.cover] : "—"}
        sub={n ? `${n.report_type} ${t(Date.parse(n.observed_at), tz)} · ${n.group}` : "No sky report yet this climate day"} />
      <Tile testId="clouds-rest" label="Clouds rest of day" value={r ? (r.min_pct === r.max_pct ? `${r.min_pct}%` : `${r.min_pct}–${r.max_pct}%`) : "—"}
        sub={r ? `NBM ${formatZulu(sky.nbm_cycle)} forecast, peak ${t(Date.parse(r.peak_at), tz)}` : sky.nbm_cycle ? "No NBM hours left today" : "No NBM run for this station"} />
    </>
  );
} // prettier-ignore

interface TimelineProps {
  s: SunNow;
  start: number;
  now: number;
  tz: string;
  lat: number;
  lon: number;
  sky: SkyResponse | null;
  sumId: string;
}

function Timeline({ s, start, now, tz, lat, lon, sky, sumId }: TimelineProps) {
  const x = (ms: number) => X0 + ((Math.max(start, Math.min(start + DAY, ms)) - start) / DAY) * XW;
  const { civilDawn, sunrise, solarNoon, sunset, civilDusk, peakElevation } = s.day;
  const peak = Math.max(peakElevation, 1);
  const sunY = (e: number) => 90 - (Math.max(0, e) / peak) * 60;
  const path: string[] = [];
  if (sunrise !== null && sunset !== null) {
    for (let m = sunrise; m < sunset; m += 15 * 60_000)
      path.push(`${x(m).toFixed(1)} ${sunY(sunElevation(lat, lon, m)).toFixed(1)}`);
    path.push(`${x(sunset).toFixed(1)} 90.0`);
  }
  const nx = x(now);
  const elev = sunElevation(lat, lon, now);
  const nowLabel = `Now ${t(now, tz)}`;
  const ticks = [0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => start + h * HOUR);
  return (
    <svg viewBox="0 0 1200 330" width="100%" role="img" aria-labelledby={sumId} className="block" data-testid="sun-chart">
      <rect x={X0} y={20} width={XW} height={70} fill="#22304A" />
      {civilDawn !== null && civilDusk !== null ? <rect x={x(civilDawn)} y={20} width={x(civilDusk) - x(civilDawn)} height={70} fill="#6F86A8" /> : null}
      {sunrise !== null && sunset !== null ? <rect x={x(sunrise)} y={20} width={x(sunset) - x(sunrise)} height={70} fill="#F6E7C6" /> : null}
      {path.length ? <path d={`M${path.join(" L")}`} fill="none" stroke="#E8A93A" strokeWidth={2} strokeDasharray="4 3" /> : null}
      {elev > 0 ? <circle cx={nx} cy={sunY(elev)} r={8} fill="#F2B233" stroke="#FFFFFF" strokeWidth={2} /> : null}
      <path d={`M${nx.toFixed(1)} 14 V300`} stroke="#101A1C" strokeWidth={2} />
      <text x={nx > 1040 ? nx - 6 : nx + 6} y={14} textAnchor={nx > 1040 ? "end" : "start"} fontFamily="Inter" fontSize={12} fontWeight={700} fill="#101A1C">{nowLabel}</text>
      {sunrise !== null ? <SunLabel x={x(sunrise)} text={`Sunrise ${t(sunrise, tz).replace(/ [AP]M$/, "")}`} /> : null}
      {solarNoon !== null ? <SunLabel x={x(solarNoon)} text={`Solar noon ${t(solarNoon, tz).replace(/ [AP]M$/, "")}`} /> : null}
      {sunset !== null ? <SunLabel x={x(sunset)} text={`Sunset ${t(sunset, tz).replace(/ [AP]M$/, "")}`} /> : null}
      {sky ? <SkyRow sky={sky} tz={tz} /> : null}
      {sky ? <Temps sky={sky} x={x} tz={tz} start={start} /> : null}
      {ticks.map((ms) => (
        <text key={ms} x={x(ms)} y={318} textAnchor="middle" fontFamily="Inter" fontSize={10.5} fill="#56625F">{t(ms, tz).replace(":00", "")}</text>
      ))}
      <text x={52} y={60} textAnchor="end" fontFamily="Inter" fontSize={11} fill="#56625F">Sun</text>
      <text x={52} y={151} textAnchor="end" fontFamily="Inter" fontSize={11} fill="#56625F">Sky</text>
    </svg>
  ); // prettier-ignore
}

function SunLabel({ x, text }: { x: number; text: string }) {
  return <text x={x} y={108} textAnchor="middle" fontFamily="Inter" fontSize={11.5} fontWeight={600} fill="#2A3533">{text}</text>; // prettier-ignore
}

function SkyRow({ sky, tz }: { sky: SkyResponse; tz: string }) {
  const w = XW / 24;
  return (
    <g data-testid="sky-row">
      {sky.hours.slice(0, 24).map((h, i) => {
        const cx = X0 + i * w;
        const hour = t(Date.parse(h.start), tz).replace(":00", "");
        const past = Date.parse(h.start) <= Date.parse(sky.generated_at);
        let fill = "none";
        let label = "—";
        let title: string;
        let dashed = false;
        if (past) {
          if (h.observed) {
            fill = `rgba(94,107,112,${COVER_ALPHA[h.observed.cover]})`;
            label = h.observed.cover;
            title = `${hour}: ${h.observed.group}, ${h.observed.report_type} ${t(Date.parse(h.observed.observed_at), tz)}`;
          } else title = `${hour}: no sky report in this hour`;
        } else {
          dashed = true;
          if (h.nbm_sky_pct !== null) {
            fill = `rgba(94,107,112,${pctAlpha(h.nbm_sky_pct)})`;
            label = `${h.nbm_sky_pct}%`;
            title = `${hour}: NBM ${h.nbm_sky_pct}% cloud (run ${formatZulu(sky.nbm_cycle)})`;
          } else title = `${hour}: no NBM value for this hour`;
        }
        return (
          <g key={h.start} data-testid="sky-cell" data-kind={past ? "metar" : "nbm"}>
            <title>{title}</title>
            <rect x={cx + 1.5} y={130} width={w - 3} height={34} rx={5} fill={fill} stroke={dashed ? "#56625F" : label === "—" ? "#DDE1DC" : "none"} strokeDasharray={dashed || label === "—" ? "3 2" : undefined} />
            <text x={cx + w / 2} y={152} textAnchor="middle" fontFamily="JetBrains Mono" fontSize={9.5} fill={label === "—" ? "#56625F" : "#101A1C"}>{label}</text>
          </g>
        );
      })}
    </g>
  ); // prettier-ignore
}

function Temps({
  sky,
  x,
  tz,
  start,
}: {
  sky: SkyResponse;
  x: (ms: number) => number;
  tz: string;
  start: number;
}) {
  const obs = sky.observed_temps.map((o) => ({
    ms: Date.parse(o.observed_at),
    f: o.temp.f_rounded,
    o,
  }));
  const nbm = sky.hours
    .filter((h) => h.nbm_temp_f !== null)
    .map((h) => ({ ms: Date.parse(h.start), f: h.nbm_temp_f! }));
  const all = [...obs.map((p) => p.f), ...nbm.map((p) => p.f)];
  const u = sky.usual_high;
  const band = u ? (
    <g data-testid="usual-high">
      <title>{`Middle 50% of daily-high times, ${u.days} days in ${u.first_year}–${u.last_year} (${u.source})`}</title>
      <rect x={x(start + u.start_minute * 60_000)} y={185} width={x(start + u.end_minute * 60_000) - x(start + u.start_minute * 60_000)} height={110} fill="#F0C9A8" fillOpacity={0.35} />
      <text x={(x(start + u.start_minute * 60_000) + x(start + u.end_minute * 60_000)) / 2} y={199} textAnchor="middle" fontFamily="Inter" fontSize={11} fontWeight={600} fill="#8A3A0E">usual time of high</text>
    </g>
  ) : null; // prettier-ignore
  if (!all.length) {
    return (
      <>
        {band}
        <text x={610} y={250} textAnchor="middle" fontFamily="Inter" fontSize={12} fill="#56625F">No temperatures yet this climate day</text>
      </>
    ); // prettier-ignore
  }
  const lo = Math.min(...all) - 2;
  const hi = Math.max(...all) + 2;
  const y = (f: number) => 285 - ((f - lo) / Math.max(1, hi - lo)) * 80;
  const step = Math.max(1, Math.round((hi - lo) / 3));
  const grid = [lo + 1, lo + 1 + step, lo + 1 + 2 * step].filter((v) => v < hi);
  return (
    <g data-testid="temp-lines">
      {grid.map((g) => (
        <g key={g}>
          <text x={52} y={y(g) + 4} textAnchor="end" fontFamily="JetBrains Mono" fontSize={10.5} fill="#56625F">{g}°</text>
          <path d={`M${X0} ${y(g).toFixed(1)} H${X0 + XW}`} stroke="#ECEFEC" />
        </g>
      ))}
      {band}
      {segments(obs).map((seg, i) => <path key={`o${i}`} d={line(seg, x, y)} fill="none" stroke="#C24E12" strokeWidth={2.5} data-testid="temp-observed" />)}
      {segments(nbm).map((seg, i) => <path key={`n${i}`} d={line(seg, x, y)} fill="none" stroke="#C24E12" strokeWidth={2} strokeDasharray="5 4" data-testid="temp-nbm" />)}
      {obs.map((p) => (
        <circle key={p.o.observed_at} cx={x(p.ms)} cy={y(p.f)} r={3} fill="#C24E12">
          <title>{spokenTemp("METAR", p.o.temp, t(p.ms, tz))}</title>
        </circle>
      ))}
      {nbm.map((p) => (
        <circle key={`nbm${p.ms}`} cx={x(p.ms)} cy={y(p.f)} r={2.5} fill="#FFFFFF" stroke="#C24E12">
          <title>{`NBM ${p.f} °F at ${t(p.ms, tz)} (run ${formatZulu(sky.nbm_cycle)})`}</title>
        </circle>
      ))}
    </g>
  ); // prettier-ignore
}

/** Split where two points are more than 90 min apart, so no line crosses a gap. */
function segments<P extends { ms: number }>(pts: P[]): P[][] {
  const out: P[][] = [];
  for (const p of pts) {
    const last = out.at(-1);
    if (last && p.ms - last.at(-1)!.ms <= GAP_MS) last.push(p);
    else out.push([p]);
  }
  return out;
}

function line(seg: { ms: number; f: number }[], x: (ms: number) => number, y: (f: number) => number): string {
  return seg.map((p, i) => `${i ? "L" : "M"}${x(p.ms).toFixed(1)} ${y(p.f).toFixed(1)}`).join(" ");
} // prettier-ignore

function Legend() {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-[12px] text-text-2">
      <span><span className="inline-block h-2.5 w-3.5 border border-[#E0CFA6] bg-[#F6E7C6] align-middle" /> daylight</span>
      <span><span className="inline-block h-2.5 w-3.5 bg-[#6F86A8] align-middle" /> twilight</span>
      <span><span className="inline-block h-2.5 w-3.5 bg-[#22304A] align-middle" /> night</span>
      <span>Sky: METAR cover so far (CLR/FEW/SCT/BKN/OVC), then dashed = NBM forecast cloud %; — = no report</span>
      <span><span className="inline-block w-[18px] border-t-[2.5px] border-[#C24E12] align-middle" /> observed · <span className="inline-block w-[18px] border-t-2 border-dashed border-[#C24E12] align-middle" /> NBM hourly forecast</span>
    </div>
  ); // prettier-ignore
}
