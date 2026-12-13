"use client";

/**
 * Other services · Netflix Top 10 · US daily (owner 2026-12-13, design
 * design/services/NetflixTop10.dc.html). Premium: the day picker, 4 tiles, the TV and movie lists
 * (rows open to the title's daily rank over the last 7 saved days), "This week so far" and the
 * legend, all from /api/premium/services/netflix/*. Free and signed out: the header, a disabled
 * picker and the lock; no request for titles or ranks. Titles and numbers only: no artwork, no
 * Netflix URL. A day not captured says so; nothing is guessed.
 */
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";

import { TrialButton } from "@/components/billing/TrialButton";
import { Skeleton } from "@/components/states";
import { useNow } from "@/lib/hooks";
import {
  type NfDay,
  type NfDays,
  type NfRow,
  type NfTitle,
  type NfType,
  seasonLabel,
} from "@/lib/netflix/types";
import {
  addDays,
  etDate,
  lastSaved,
  moveOf,
  moveText,
  nextOfficialChart,
  ordinal,
  type WeekList,
} from "@/lib/netflix/week";
import { usePremiumTier } from "@/lib/premium/client";

const BASE = "/api/premium/services/netflix";
const lbl = "text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase";
const card = "rounded-[16px] border border-border bg-surface";

interface DayResp {
  day: NfDay;
  prev: { date: string; status: string; tv1: string | null; movie1: string | null } | null;
}
interface WeekResp {
  week_start: string;
  week_end: string;
  through: string;
  saved_days: number;
  failed_days: number;
  tv: WeekList;
  movie: WeekList;
}
type Got<T> =
  | { state: "loading" }
  | { state: "ok"; data: T }
  | { state: "missing" }
  | { state: "down"; last: string | null }
  | { state: "forbidden" };

/** GET a Premium route; keeps the 503 body's last capture time. */
function useJson<T>(url: string | null): Got<T> {
  const [got, setGot] = useState<{ url: string; v: Got<T> } | null>(null);
  useEffect(() => {
    if (!url) return;
    let live = true;
    (async () => {
      let v: Got<T>;
      try {
        const r = await fetch(url, { credentials: "same-origin" });
        const body = (await r.json().catch(() => ({}))) as { last_successful_run_at?: string | null };
        v = r.ok ? { state: "ok", data: body as T } : r.status === 404 ? { state: "missing" } : r.status === 403 ? { state: "forbidden" } : { state: "down", last: body.last_successful_run_at ?? null };
      } catch {
        v = { state: "down", last: null };
      }
      if (live) setGot({ url, v });
    })();
    return () => {
      live = false;
    };
  }, [url]);
  return got && got.url === url ? got.v : { state: "loading" };
} // prettier-ignore

const fmt = (iso: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(new Date(`${iso}T00:00:00Z`));
const short = (iso: string) => fmt(iso, { month: "short", day: "numeric" });
const chip = (iso: string) => `${fmt(iso, { weekday: "short" })} ${fmt(iso, { day: "numeric" })}`;
/** "Mon Dec 7" (the design's style, no comma). */
const wd = (iso: string) =>
  fmt(iso, { weekday: "short", month: "short", day: "numeric" }).replace(",", "");
const long = (iso: string) => fmt(iso, { weekday: "long", month: "short", day: "numeric" });
function capturedAt(iso: string): string {
  return `${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(iso)).replace(/,(?= \d+:)/, ",")} ET`;
} // prettier-ignore

export function NetflixTop10() {
  const { pending, premium } = usePremiumTier();
  if (pending) return <Skeleton className="h-[600px]" label="Loading" />;
  return premium ? <Premium /> : <Free />;
}

// ---------------------------------------------------------------- free

function Free() {
  const now = useNow(60_000);
  const today = now === null ? null : etDate(now);
  const days = today ? Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)) : [];
  return (
    <>
      <Picker days={days.map((d) => ({ date: d, status: "ok" as const }))} day={today} disabled />
      <section data-testid="netflix-locked" className={`${card} flex flex-col items-center gap-3 p-7 text-center`}>
        <span className="font-display text-[20px] font-semibold">Daily Netflix Top 10 tracking</span>
        <span className="max-w-[540px] text-[14px] text-muted">See the US TV and movie Top 10 every day, movement since yesterday, days at #1, and the week so far before Tuesday&apos;s official chart. Included with Premium.</span>
        <TrialButton />
      </section>
    </>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- picker

function Picker({
  days,
  day,
  disabled = false,
  onPick,
}: {
  days: NfDays["days"];
  day: string | null;
  disabled?: boolean;
  onPick?: (d: string) => void;
}) {
  const i = day ? days.findIndex((d) => d.date === day) : -1;
  const prev = i > 0 ? days[i - 1]!.date : null;
  const next = i >= 0 && i < days.length - 1 ? days[i + 1]!.date : null;
  const shown = day ? lastSaved(days, days.at(-1)?.date ?? day).slice(-7) : days.slice(-7);
  const btn =
    "min-h-9 rounded-[8px] border border-[#CFD5D1] bg-surface px-3.5 text-[13px] font-medium text-text-2 disabled:opacity-50";
  return (
    <section aria-label="Pick a day" data-testid="netflix-picker" className={`${card} flex flex-wrap items-center gap-x-3.5 gap-y-2.5 px-[18px] py-3.5`}>
      <button type="button" className={btn} aria-label="Previous day" disabled={disabled || !prev} onClick={() => prev && onPick?.(prev)}>← Prev</button>
      <div role="group" aria-label="Last 7 saved days" className="flex flex-wrap gap-1.5 rounded-[9px] bg-[#E7EAE6] p-[3px]">
        {shown.map((d) => (
          <button key={d.date} type="button" disabled={disabled} aria-pressed={d.date === day} onClick={() => onPick?.(d.date)}
            className={`min-h-9 rounded-[7px] px-3 text-[13px] font-medium disabled:cursor-not-allowed ${d.date === day && !disabled ? "bg-surface text-ink shadow-[0_1px_2px_rgba(16,26,28,.14)]" : "text-muted"}`}>
            {chip(d.date)}{d.status === "failed" ? " ·" : ""}
          </button>
        ))}
      </div>
      <button type="button" className={btn} aria-label="Next day" disabled={disabled || !next} onClick={() => next && onPick?.(next)}>Next →</button>
      <label className="flex items-center gap-2 text-[13.5px] sm:ml-auto">
        Any date
        <input type="date" disabled={disabled} value={day ?? ""} max={days.at(-1)?.date} onChange={(e) => e.target.value && onPick?.(e.target.value)}
          className="h-[38px] rounded-[8px] border border-[#CFD5D1] bg-surface px-2.5 text-[14px] disabled:opacity-50" />
      </label>
    </section>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- Premium

function Unavailable({ last }: { last: string | null }) {
  return (
    <p role="status" data-testid="netflix-unavailable" className={`${card} px-[22px] py-4 text-[14px] text-text-2`}>
      Netflix data is temporarily unavailable. Last successful capture: {last ? capturedAt(last) : "unknown"}.
    </p>
  ); // prettier-ignore
}

function Premium() {
  const router = useRouter();
  const q = useSearchParams().get("date");
  const days = useJson<NfDays>(`${BASE}/days`);
  const date = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : null;
  const day = useJson<DayResp>(`${BASE}/day${date ? `?date=${date}` : ""}`);
  const sel = date ?? (day.state === "ok" ? day.data.day.date : null);
  const week = useJson<WeekResp>(sel ? `${BASE}/week?date=${sel}` : null);
  const pick = (d: string) => router.push(`/services/netflix-top10?date=${d}`, { scroll: false });
  if (days.state === "down" || (day.state === "down" && days.state !== "ok"))
    return (
      <Unavailable
        last={days.state === "down" ? days.last : day.state === "down" ? day.last : null}
      />
    );
  return (
    <>
      <Picker days={days.state === "ok" ? days.data.days : []} day={sel} onPick={pick} />
      {day.state === "loading" || days.state === "loading" ? (
        <Skeleton className="h-[700px]" label="Loading the Top 10" />
      ) : day.state === "down" ? (
        <Unavailable last={day.last} />
      ) : day.state === "missing" || day.state === "forbidden" ? (
        <p data-testid="netflix-not-captured" className={`${card} px-[22px] py-4 text-[14px]`}>Not captured on this day{date ? ` (${long(date)})` : ""}. A missed capture day is never filled in.</p>
      ) : (
        <Day d={day.data} days={days.state === "ok" ? days.data.days : []} week={week} />
      )}
      <section className={`${card} flex flex-wrap gap-x-[18px] gap-y-1.5 px-5 py-3.5 text-[12.5px] text-muted`} data-testid="netflix-legend">
        <span><b>Move</b>: change vs the previous saved day</span>
        <span><b>Days in</b>: days in the Top 10 up to this day</span>
        <span><b>At #1</b>: days at #1 up to this day</span>
        <span>A missed capture day shows &quot;Not captured&quot;, never a guess.</span>
      </section>
    </>
  ); // prettier-ignore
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
      <span className="font-display text-[20px] font-semibold sm:text-[22px]">{value}</span>
      <span className="text-[12px] text-muted">{sub}</span>
    </div>
  ); // prettier-ignore
}

const STATUS_TEXT = {
  ok: "status ok · TV and movies",
  partial: "status partial · one list not captured",
  failed: "not captured",
} as const;

function Day({ d, days, week }: { d: DayResp; days: NfDays["days"]; week: Got<WeekResp> }) {
  const now = useNow(60_000);
  const { day, prev } = d;
  const tv1 = day.tv[0]?.rank === 1 ? day.tv[0] : null;
  const mv1 = day.movie[0]?.rank === 1 ? day.movie[0] : null;
  const chart = now === null ? null : nextOfficialChart(now);
  const failed = day.status === "failed";
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="netflix-tiles">
        <Tile testId="tile-captured" label="Captured" value={day.captured_at && !failed ? capturedAt(day.captured_at) : "Not captured"} sub={failed ? `Not captured on ${long(day.date)}` : STATUS_TEXT[day.status]} />
        <Tile testId="tile-tv1" label="#1 TV today" value={tv1?.title ?? "—"} sub={tv1 ? `${seasonLabel(tv1.season) ? `${seasonLabel(tv1.season)} · ` : ""}${ordinal(tv1.days_at_1)} day at #1` : "TV list not captured"} />
        <Tile testId="tile-movie1" label="#1 movie today" value={mv1?.title ?? "—"}
          sub={!mv1 ? "Movie list not captured" : mv1.rank_yesterday !== null && mv1.rank_yesterday !== 1 && prev?.movie1 && prev.movie1 !== mv1.title ? `took #1 from ${prev.movie1}` : mv1.is_new ? "new today, at #1" : `${ordinal(mv1.days_at_1)} day at #1`} />
        <Tile testId="tile-official" label="Next official weekly chart" value={chart ? long(chart.tuesday).replace(/^(\w+), /, "$1, ") : "—"}
          sub={chart ? `${chart.daysLeft} day${chart.daysLeft === 1 ? "" : "s"} · covers ${wd(chart.weekStart)} – ${wd(chart.weekEnd)}` : ""} />
      </div>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <List type="tv" label="TV shows" rows={day.tv} day={day} days={days} />
        <List type="movie" label="Movies" rows={day.movie} day={day} days={days} />
      </div>
      <Week w={week} />
    </>
  ); // prettier-ignore
}

const COLS =
  "grid-cols-[30px_minmax(0,1fr)_38px_36px_32px] sm:grid-cols-[44px_minmax(0,1fr)_56px_70px_60px]";

function List({
  type,
  label,
  rows,
  day,
  days,
}: {
  type: NfType;
  label: string;
  rows: NfRow[];
  day: NfDay;
  days: NfDays["days"];
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section aria-labelledby={`h-${type}`} data-testid={`netflix-${type}`} className={`${card} overflow-hidden`}>
      <div className="flex items-baseline justify-between px-[18px] pt-4 pb-1.5">
        <h2 id={`h-${type}`} className="font-display text-[19px] font-semibold">{label}</h2>
        <span className="text-[12px] text-muted-2">vs previous saved day</span>
      </div>
      {!rows.length ? (
        <p className="border-t border-hairline px-4 py-4 text-[14px]" data-testid="list-not-captured">Not captured{day.status === "failed" ? " on this day" : ""}.</p>
      ) : (
        <>
          <div aria-hidden className={`grid ${COLS} gap-2 px-3 sm:gap-2.5 sm:px-4 py-2.5 text-[10.5px] font-semibold tracking-[.06em] text-muted uppercase`}>
            <span>Rank</span><span>Title</span><span>Move</span><span>Days in</span><span>At #1</span>
          </div>
          <ul>
            {rows.map((r) => <Row key={`${r.rank}-${r.title_id}`} r={r} day={day.date} days={days} open={open === r.rank} onToggle={() => setOpen((o) => (o === r.rank ? null : r.rank))} />)}
          </ul>
        </>
      )}
    </section>
  ); // prettier-ignore
}

function MoveCell({ r }: { r: NfRow }) {
  const m = moveOf(r);
  if (m.kind === "new") return <span className="rounded-full bg-brand-tint px-2 py-0.5 text-[11px] font-semibold tracking-[.04em] text-brand-hover">NEW</span>;
  const color = m.kind === "up" ? "text-brand font-semibold" : m.kind === "down" ? "text-[#B2450D] font-semibold" : "text-muted-2";
  return <span className={`font-mono ${color}`} title={m.kind === "none" ? "No earlier saved day to compare with" : undefined}>{moveText(m)}</span>;
} // prettier-ignore

function Row({
  r,
  day,
  days,
  open,
  onToggle,
}: {
  r: NfRow;
  day: string;
  days: NfDays["days"];
  open: boolean;
  onToggle: () => void;
}) {
  const panel = useId();
  const s = seasonLabel(r.season);
  return (
    <li className="border-t border-hairline" data-testid="netflix-row" data-title={r.title_id}>
      <button type="button" aria-expanded={open} aria-controls={panel} onClick={onToggle}
        className={`grid w-full cursor-pointer ${COLS} items-center gap-2 px-3 sm:gap-2.5 sm:px-4 py-[11px] text-left hover:bg-[#F1F3F0] focus-visible:outline-2 focus-visible:outline-brand`}>
        <span className={`font-display text-[20px] font-bold sm:text-[24px] ${r.rank === 1 ? "text-brand" : "text-ink"}`}>{r.rank}</span>
        <span className="min-w-0 text-[14px] font-semibold sm:text-[14.5px]">{r.title}{s ? <span className="ml-1.5 inline-block rounded-full bg-[#ECEFEC] px-2 py-0.5 align-[1px] text-[11px] font-semibold text-text-2">{s}</span> : null}</span>
        <span><MoveCell r={r} /></span>
        <span className="font-mono text-[13px]">{r.days_in_top10}</span>
        <span className="font-mono text-[13px]">{r.days_at_1 ? <b className="text-premium-text">{r.days_at_1}</b> : 0}</span>
      </button>
      <div id={panel} hidden={!open}>{open ? <TitleDetail id={r.title_id} day={day} days={days} /> : null}</div>
    </li>
  ); // prettier-ignore
}

function TitleDetail({ id, day, days }: { id: number; day: string; days: NfDays["days"] }) {
  const t = useJson<NfTitle>(`${BASE}/title/${id}`);
  const wanted = lastSaved(days, day, 7);
  if (t.state === "loading")
    return (
      <div className="px-4 pb-4 pl-[70px]">
        <Skeleton className="h-[110px]" label="Loading the title" />
      </div>
    );
  if (t.state !== "ok")
    return (
      <p className="px-4 pb-4 pl-[70px] text-[13px] text-muted">
        The title&apos;s history is unavailable right now.
      </p>
    );
  const ranks = new Map(t.data.history.map((h) => [h.date, h.rank]));
  const pts = wanted.map((d, i) => ({
    date: d.date,
    rank: ranks.get(d.date) ?? null,
    x: wanted.length > 1 ? 20 + (380 * i) / (wanted.length - 1) : 210,
  }));
  const y = (rank: number) => 18 + (rank - 1) * (56 / 9);
  const segs: (typeof pts)[] = [];
  for (const p of pts) {
    if (p.rank === null) segs.push([]);
    else (segs.at(-1) ?? segs[segs.push([]) - 1]!).push(p);
  }
  const first = t.data.history[0]?.date;
  const alt = `Daily rank of ${t.data.title}, last ${wanted.length} saved days: ${pts.map((p) => `${short(p.date)} ${p.rank ? `#${p.rank}` : "not in the Top 10"}`).join(", ")}.`;
  return (
    <div className="flex flex-col gap-2 px-4 pb-4 sm:pl-[70px]" data-testid="netflix-title-detail">
      <span className={lbl}>Daily rank, last {wanted.length} saved days</span>
      <svg viewBox="0 0 420 96" width="420" role="img" aria-label={alt} className="block max-w-full">
        {segs.filter((s) => s.length).map((s, i) => <path key={i} d={s.map((p, j) => `${j ? "L" : "M"}${p.x.toFixed(1)} ${y(p.rank!).toFixed(1)}`).join(" ")} fill="none" stroke="#0A6E69" strokeWidth={2} />)}
        {pts.map((p) => (
          <g key={p.date}>
            {p.rank !== null ? (
              <>
                <circle cx={p.x} cy={y(p.rank)} r={4} fill="#0A6E69" />
                <text x={p.x} y={y(p.rank) - 7} textAnchor="middle" fontFamily="JetBrains Mono" fontSize={10} fill="#2A3533">#{p.rank}</text>
              </>
            ) : <text x={p.x} y={44} textAnchor="middle" fontFamily="Inter" fontSize={10} fill="#8A938F">—</text>}
            <text x={p.x} y={92} textAnchor="middle" fontFamily="Inter" fontSize={10} fill="#56625F">{short(p.date)}</text>
          </g>
        ))}
      </svg>
      <span className="text-[12px] text-muted" data-testid="netflix-title-summary">
        Best rank {t.data.best_rank ? `#${t.data.best_rank}` : "—"} · {t.data.days_in_top10} day{t.data.days_in_top10 === 1 ? "" : "s"} in the Top 10 · {t.data.days_at_1} day{t.data.days_at_1 === 1 ? "" : "s"} at #1{first ? ` · first seen ${short(first)}` : ""}
      </span>
    </div>
  ); // prettier-ignore
}

function Week({ w }: { w: Got<WeekResp> }) {
  return (
    <section aria-labelledby="h-week" data-testid="netflix-week" className={`${card} flex flex-col gap-2.5 px-4 py-5 sm:px-[22px]`}>
      <div className="flex flex-col gap-1">
        <h2 id="h-week" className="font-display text-[19px] font-semibold">This week so far{w.state === "ok" ? ` · ${wd(w.data.week_start)} – ${wd(w.data.week_end)}` : ""}</h2>
        <span className="text-[13px] text-muted">From our daily captures, the same Monday–Sunday week the official chart covers. The official chart ranks by views, so it can differ from the daily ranks.</span>
      </div>
      {w.state === "loading" ? <Skeleton className="h-[160px]" label="Loading the week" /> : w.state !== "ok" ? (
        <p className="text-[13.5px] text-muted">The week is unavailable right now.</p>
      ) : (
        <ul>
          {(["tv", "movie"] as const).flatMap((k) => {
            const list = w.data[k];
            if (!list.captured) return [<li key={k} className="border-b border-hairline py-2 text-[13px] text-muted">{k === "tv" ? "TV" : "Movies"}: not captured this week.</li>];
            return list.rows.map((r) => (
              <li key={`${k}${r.title_id}`} className="grid grid-cols-[58px_minmax(0,1fr)] gap-2 border-b border-hairline py-2 text-[13px] sm:grid-cols-[58px_minmax(0,1fr)_150px_100px]" data-testid="week-row">
                <span className={`self-start justify-self-start rounded-full px-2 py-0.5 text-[11px] font-semibold ${k === "tv" ? "bg-[#EEF3F8] text-[#1D4E89]" : "bg-[#FBF1E8] text-[#8A3A0E]"}`}>{k === "tv" ? "TV" : "Movie"}</span>
                <b className="min-w-0">{r.title}{seasonLabel(r.season) ? `: ${seasonLabel(r.season)}` : ""}</b>
                <span className="font-mono max-sm:col-start-2">{r.days_at_1 ? `${r.days_at_1} of ${list.captured} days at #1` : `0 days at #1`}</span>
                <span className="font-mono text-muted max-sm:col-start-2">avg rank {r.avg_rank.toFixed(1)}</span>
              </li>
            ));
          })}
        </ul>
      )}
      {w.state === "ok" && w.data.failed_days ? <span className="text-[12px] text-muted-2">{w.data.failed_days} day{w.data.failed_days === 1 ? " was" : "s were"} not captured this week and {w.data.failed_days === 1 ? "is" : "are"} not counted.</span> : null}
    </section>
  ); // prettier-ignore
}
