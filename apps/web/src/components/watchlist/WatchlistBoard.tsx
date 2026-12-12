"use client";

/**
 * v4 Part A: /watchlist (owner 2026-12-12, design design/v4/Watchlist.dc.html). Premium: the
 * user's stations as cards or a table, live (60 s while the tab is visible, paused when hidden:
 * the shared Premium data store), with add, remove and reorder. Free and signed out: the title
 * and the design's locked box, and no request to /api/premium/*.
 */
import Link from "next/link";
import { useId, useMemo, useRef, useState } from "react";

import { useNow } from "@/lib/hooks";
import { refreshPremium, usePremiumData, usePremiumTier } from "@/lib/premium/client";
import { conversionTooltip, type TempValue } from "@/lib/temp";
import { relativeAge } from "@/lib/time";
import { VENUE_LABEL } from "@/lib/venues";
import { ALLOWED, SUGGESTED, VENUES_BY_STATION, WATCHLIST_MAX } from "@/lib/watchlist/rules";
import type { WatchCard, WatchlistResponse } from "@/lib/watchlist/types";

import { TrialButton } from "../billing/TrialButton";
import { Skeleton, UpstreamDown } from "../states";

const URL_ALL = "/api/premium/watchlist";
const URL_IDS = "/api/premium/watchlist?only=ids";
const VIEW_KEY = "ef:watchlist-view";
const UP = "#C24E12";
const DOWN = "#1D4E89";

type View = "cards" | "table";

function readView(): View {
  if (typeof window === "undefined") return "cards";
  try {
    return window.localStorage.getItem(VIEW_KEY) === "table" ? "table" : "cards";
  } catch {
    return "cards";
  }
}

function saveView(v: View) {
  try {
    window.localStorage.setItem(VIEW_KEY, v);
  } catch {
    // private mode or storage off: the choice just isn't remembered
  }
}

async function send(method: "POST" | "DELETE" | "PATCH", url: string, body?: unknown): Promise<{ ok: boolean; status: number }> {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); // prettier-ignore
  await Promise.all([refreshPremium(URL_ALL), refreshPremium(URL_IDS)]);
  return { ok: res.ok, status: res.status };
} // prettier-ignore

export function WatchlistBoard() {
  const { pending, premium } = usePremiumTier();
  if (pending) return <Skeleton className="h-[420px]" label="Loading watchlist" />;
  if (!premium) return <Locked />;
  return <Board />;
}

function Locked() {
  return (
    <>
      <h1 className="font-display text-[40px] font-bold tracking-[-0.03em]">My watchlist</h1>
      <section data-testid="watchlist-locked" className="flex flex-col items-center gap-3 rounded-[16px] border border-border bg-surface p-7 text-center">
        <h2 className="font-display text-[20px] font-semibold">Your own live board of stations</h2>
        <p className="max-w-[520px] text-[14px] text-muted">Pick up to 12 stations and see now, high, low, 30-minute change, NBM range and rain on one screen. Saved to your account.</p>
        <TrialButton />
        <Link href="/pricing" className="text-[13px]">See what Premium includes</Link>
      </section>
    </>
  ); // prettier-ignore
}

function Board() {
  const res = usePremiumData<WatchlistResponse>(URL_ALL, true);
  // only rendered in the browser (after the session is known), so the saved choice is read at once
  const [view, setView] = useState<View>(readView);
  const [msg, setMsg] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const d = res.data;
  const ids = d?.ids ?? [];
  const cards = d && "cards" in d && d.cards ? d.cards : [];
  const byId = new Map(cards.map((c) => [c.station_id, c]));
  const full = ids.length >= WATCHLIST_MAX;

  const add = async (sid: string) => {
    const r = await send("POST", URL_ALL, { station_id: sid });
    setMsg(r.ok ? `${sid} added.` : r.status === 409 ? `${sid} is already on your watchlist.` : r.status === 422 ? `Your watchlist is full (${WATCHLIST_MAX} stations).` : `Couldn't add ${sid}.`);
  }; // prettier-ignore
  const remove = async (sid: string) => {
    const r = await send("DELETE", `${URL_ALL}/${sid}`);
    setMsg(r.ok ? `${sid} removed.` : `Couldn't remove ${sid}.`);
  };
  const move = async (order: string[], sid: string) => {
    const r = await send("PATCH", `${URL_ALL}/order`, { ids: order });
    setMsg(r.ok ? `${sid} moved.` : "Couldn't change the order.");
  };
  const up = (sid: string) => {
    const i = ids.indexOf(sid);
    if (i <= 0) return;
    const next = [...ids];
    [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
    void move(next, sid);
  };

  return (
    <>
      <section className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <h1 className="font-display text-[40px] font-bold tracking-[-0.03em]">My watchlist</h1>
          <span className="text-[14.5px] text-muted" data-testid="watchlist-count">{d ? `${ids.length} of ${WATCHLIST_MAX} stations · live, updates every 60 s · saved to your account` : "Loading…"}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <AddSearch inputRef={search} ids={ids} full={full} onAdd={add} />
          <div role="group" aria-label="View" className="flex rounded-[9px] bg-[#E7EAE6] p-[3px]">
            {(["cards", "table"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => { setView(v); saveView(v); }}
                className={`min-h-9 rounded-[7px] px-3 text-[13px] font-medium ${view === v ? "bg-surface text-ink shadow-[0_1px_2px_rgba(16,26,28,.14)]" : "text-muted hover:text-ink"}`}>
                {v === "cards" ? "Cards" : "Table"}
              </button>
            ))}
          </div>
        </div>
      </section>
      <p role="status" aria-live="polite" className="min-h-5 text-[13px] text-text-2" data-testid="watchlist-status">{msg}</p>
      {!d ? (
        res.status === "error" ? <UpstreamDown what="Your watchlist" /> : <Skeleton className="h-[300px]" label="Loading watchlist" />
      ) : !ids.length ? (
        <Empty onAdd={add} />
      ) : view === "cards" ? (
        <Cards ids={ids} byId={byId} full={full} onAddClick={() => { search.current?.scrollIntoView({ block: "center" }); search.current?.focus(); }} onReorder={move} />
      ) : (
        <Table ids={ids} byId={byId} onUp={up} onRemove={remove} />
      )}
      {d && "error" in d ? <p className="text-[13px] text-[#6B4600]">Couldn&apos;t load the latest values · retrying</p> : null}
      {ids.length ? (
        <p className="text-[12.5px] text-muted-2">
          B9 display: whole °F as each station measures; hover a value for the unrounded °F and °C. Drag cards to reorder, or use ↑ in the table. Up to {WATCHLIST_MAX} stations, settlement and nearby stations both allowed. Sources: METAR (NOAA Aviation Weather Center), 5-minute ASOS (FAA via NOAA MADIS), NBM (NOAA); rain from hourly METAR groups.
        </p>
      ) : null}
    </>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- add a station

function AddSearch({
  inputRef,
  ids,
  full,
  onAdd,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>;
  ids: string[];
  full: boolean;
  onAdd: (sid: string) => Promise<void>;
}) {
  const id = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    // nothing typed yet (the box was focused, or the "+" tile tapped): every settlement station
    if (!t) return ALLOWED.filter((s) => s.settlement).sort((a, b) => a.id.localeCompare(b.id));
    return ALLOWED.filter(
      (s) => s.id.toLowerCase().startsWith(t) || s.name.toLowerCase().includes(t),
    )
      .sort((a, b) => Number(b.settlement) - Number(a.settlement) || a.id.localeCompare(b.id))
      .slice(0, 8);
  }, [q]);
  const pick = async (sid: string) => {
    setOpen(false);
    setQ("");
    await onAdd(sid);
  };
  const listId = `${id}-list`;
  return (
    <div className="relative">
      <div className="flex h-11 min-w-[280px] items-center gap-2 rounded-[10px] border border-[#CFD5D1] bg-surface px-3">
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden><circle cx="11" cy="11" r="7" fill="none" stroke="#4A5552" strokeWidth="2" /><path d="M16.5 16.5 L21 21" stroke="#4A5552" strokeWidth="2" strokeLinecap="round" /></svg>
        <label className="sr-only" htmlFor={`${id}-q`}>Add a station</label>
        <input ref={inputRef} id={`${id}-q`} value={q} disabled={full} data-testid="watchlist-add"
          placeholder={full ? `Watchlist full (${WATCHLIST_MAX})` : "Add a station, e.g. KPHL or Philadelphia"}
          role="combobox" aria-expanded={open && results.length > 0} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={open && results[active] ? `${id}-opt-${active}` : undefined}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => { setOpen(true); setActive(0); }} onClick={() => setOpen(true)} onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            const go = (n: number) => { setOpen(true); setActive(n); document.getElementById(`${id}-opt-${n}`)?.scrollIntoView({ block: "nearest" }); };
            if (e.key === "ArrowDown") { e.preventDefault(); go(Math.min(active + 1, results.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); go(Math.max(active - 1, 0)); }
            else if (e.key === "Enter" && results[active]) { e.preventDefault(); void pick(results[active].id); }
            else if (e.key === "Escape") setOpen(false);
          }}
          className="flex-1 border-0 bg-transparent text-[14px] outline-none" />
      </div>
      {open && results.length ? (
        <ul id={listId} role="listbox" aria-label="Stations" data-testid="watchlist-options" className="absolute top-12 right-0 left-0 z-30 flex max-h-[min(360px,60vh)] flex-col overflow-y-auto rounded-[10px] border border-border bg-surface p-1 shadow-[0_8px_24px_rgba(16,26,28,.12)]">
          {results.map((s, i) => {
            const on = ids.includes(s.id);
            return (
              <li key={s.id} id={`${id}-opt-${i}`} role="option" aria-selected={i === active} aria-disabled={on || undefined}
                onMouseDown={(e) => { e.preventDefault(); if (!on) void pick(s.id); }} onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-[8px] px-2.5 py-2 text-[13.5px] ${i === active ? "bg-[#F1F3F0]" : ""} ${on ? "opacity-60" : ""}`}>
                <b className="font-mono">{s.id}</b>
                <span className="text-text-2">{s.name}</span>
                {(VENUES_BY_STATION[s.id] ?? []).map((v) => <span key={v} className="rounded-full bg-[#ECEFEC] px-1.5 py-0.5 text-[10px] font-semibold text-text-2">{VENUE_LABEL[v as keyof typeof VENUE_LABEL]}</span>)}
                {!s.settlement ? <span className="rounded-full bg-[#ECEFEC] px-1.5 py-0.5 text-[10px] font-semibold text-muted">NEARBY</span> : null}
                {on ? <span className="text-[11.5px] text-muted">on your list</span> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  ); // prettier-ignore
}

function Empty({ onAdd }: { onAdd: (sid: string) => Promise<void> }) {
  return (
    <section data-testid="watchlist-empty" className="flex flex-col items-center gap-3 rounded-[16px] border border-dashed border-[#CFD5D1] p-8 text-center">
      <h2 className="font-display text-[20px] font-semibold">Star stations to build your board</h2>
      <p className="text-[14px] text-muted">Use the star on any station page, search above, or start with one of these:</p>
      <div className="flex flex-wrap justify-center gap-2.5">
        {SUGGESTED.map((sid) => (
          <button key={sid} type="button" onClick={() => void onAdd(sid)} className="min-h-10 rounded-[8px] border border-[#CFD5D1] bg-surface px-3.5 text-[13.5px] font-medium hover:bg-[#F7F8F6]">
            + <span className="font-mono font-semibold">{sid}</span> <span className="text-muted">{(VENUES_BY_STATION[sid] ?? []).length} venues</span>
          </button>
        ))}
      </div>
    </section>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- values (B9)

function Temp({ t, className = "" }: { t: TempValue | null | undefined; className?: string }) {
  if (!t) return <span className={className}>—</span>;
  return (
    <span className={className} title={conversionTooltip(t)}>
      {t.f_rounded}°
    </span>
  );
}

function change(c: WatchCard["change_30"]): { text: string; color: string } {
  if (!c) return { text: "—", color: "#4A5552" };
  const v = c.f_rounded;
  return {
    text: v > 0 ? `+${v}°` : v < 0 ? `−${-v}°` : "0°",
    color: v > 0 ? "#A35F00" : v < 0 ? DOWN : "#4A5552",
  };
}

function nbmText(c: WatchCard | undefined): string {
  const n = c?.nbm;
  if (!n) return "—";
  const r =
    n.lo === null ? `${n.hi}° or below` : n.hi === null ? `${n.lo}° or above` : `${n.lo}–${n.hi}°`;
  return `${r} · ${n.percent}%`;
}

function rainText(c: WatchCard | undefined): string {
  const r = c?.rain_today;
  if (!r) return "—";
  return r.shown === "missing" ? "M" : r.trace ? "T (trace)" : `${r.shown} in`;
}

function Spark({ series }: { series: WatchCard["series"] }) {
  if (series.length < 2) return <span className="text-[11.5px] text-muted">no 6-hour line</span>;
  const W = 150, H = 36; // prettier-ignore
  const t0 = Date.parse(series[0]!.observed_at), t1 = Date.parse(series.at(-1)!.observed_at); // prettier-ignore
  const vs = series.map((p) => p.f_exact);
  const lo = Math.min(...vs), hi = Math.max(...vs); // prettier-ignore
  const d = series.map((p, i) => `${i ? "L" : "M"}${(((Date.parse(p.observed_at) - t0) / Math.max(1, t1 - t0)) * W).toFixed(1)},${(2 + (1 - (p.f_exact - lo) / Math.max(0.1, hi - lo)) * (H - 4)).toFixed(1)}`).join(""); // prettier-ignore
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden>
      <path d={d} fill="none" stroke="#0A6E69" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function Updated({ c }: { c: WatchCard | undefined }) {
  const now = useNow();
  if (!c?.updated_at) return <>no reading yet</>;
  return (
    <>
      {c.stale ? "delayed · " : ""}updated {now === null ? "" : relativeAge(c.updated_at, now)}
    </>
  );
}

function Badges({ c }: { c: WatchCard }) {
  return (
    <span className="flex items-center gap-1.5">
      {c.upwind ? (
        <span title={c.upwind.text} data-testid="upwind-badge" className="rounded-full bg-[#FFF1E2] px-2 py-1 text-[11px] font-semibold tracking-[.04em] text-[#8A4100]">
          {c.upwind.kind === "drop" ? "UPWIND DROP" : "UPWIND WIND TURN"}
        </span>
      ) : null}
      {c.latest ? <span className="rounded-full bg-[#ECEFEC] px-2 py-1 text-[11px] font-semibold tracking-[.04em] text-text-2">{c.latest.source === "hfmetar" ? "5-MIN" : c.latest.source === "speci" ? "SPECI" : "METAR"}</span> : null}
    </span>
  ); // prettier-ignore
}

function StationLink({ c, sid }: { c: WatchCard | undefined; sid: string }) {
  if (c?.role === "nearby") return <span className="font-mono text-[18px] font-bold">{sid}</span>;
  return (
    <Link
      href={`/station/${sid}`}
      className="font-mono text-[18px] font-bold text-ink no-underline hover:underline"
    >
      {sid}
    </Link>
  );
}

// ---------------------------------------------------------------- cards

function Cards({
  ids,
  byId,
  full,
  onAddClick,
  onReorder,
}: {
  ids: string[];
  byId: Map<string, WatchCard>;
  full: boolean;
  onAddClick: () => void;
  onReorder: (order: string[], sid: string) => Promise<void>;
}) {
  const [drag, setDrag] = useState<string | null>(null);
  const drop = (target: string) => {
    if (!drag || drag === target) return;
    const next = ids.filter((x) => x !== drag);
    next.splice(next.indexOf(target), 0, drag);
    void onReorder(next, drag);
    setDrag(null);
  };
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="watchlist-cards">
      {ids.map((sid) => {
        const c = byId.get(sid);
        const ch = change(c?.change_30 ?? null);
        return (
          <article key={sid} data-testid={`watch-card-${sid}`} draggable onDragStart={() => setDrag(sid)} onDragOver={(e) => e.preventDefault()} onDrop={() => drop(sid)}
            className={`flex cursor-grab flex-col gap-2.5 rounded-[16px] border border-border bg-surface px-[18px] py-4 ${c?.stale ? "ef-stale" : ""} ${drag === sid ? "opacity-60" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-0.5"><StationLink c={c} sid={sid} /><span className="text-[12.5px] text-muted">{c?.name ?? ""}</span></div>
              {c ? <Badges c={c} /> : null}
            </div>
            <div className="flex items-end justify-between gap-2.5">
              <div className="flex items-start gap-[3px]">
                <span className="font-display text-[52px] leading-[0.9] font-semibold tracking-[-0.03em]" title={c?.latest ? conversionTooltip(c.latest.temp) : undefined}>{c?.latest ? c.latest.temp.f_rounded : "—"}</span>
                <span className="font-display text-[18px] font-medium text-muted">°F</span>
              </div>
              {c ? <Spark series={c.series} /> : null}
            </div>
            <div className="grid grid-cols-3 gap-1.5 font-mono text-[12.5px]">
              <span><span className="block font-sans text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase">High</span><b style={{ color: UP }}><Temp t={c?.high_so_far?.temp} /></b></span>
              <span><span className="block font-sans text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase">Low</span><b style={{ color: DOWN }}><Temp t={c?.low_so_far?.temp} /></b></span>
              <span><span className="block font-sans text-[11px] font-semibold tracking-[.06em] text-muted-2 uppercase">30 min</span><b style={{ color: ch.color }}>{ch.text}</b></span>
            </div>
            <div className="flex flex-col gap-[3px] border-t border-hairline pt-2 text-[12.5px]">
              <span><span className="text-muted">NBM most likely:</span> <b className="font-mono">{nbmText(c)}</b></span>
              <span><span className="text-muted">Rain today:</span> <b className="font-mono">{rainText(c)}</b></span>
              <span className="text-muted-2">{c?.venues.length ? `${c.venues.map((v) => VENUE_LABEL[v]).join(" · ")} · ` : c?.role === "nearby" ? "Nearby station · " : ""}<Updated c={c} /></span>
            </div>
          </article>
        );
      })}
      {!full ? (
        <button type="button" onClick={onAddClick} data-testid="watchlist-add-card" className="flex min-h-[260px] flex-col items-center justify-center gap-2 rounded-[16px] border border-dashed border-[#CFD5D1] bg-transparent p-4 text-[15px] font-medium text-muted hover:text-ink">
          <span className="text-[28px] leading-none" aria-hidden>+</span>Add a station
        </button>
      ) : null}
    </div>
  ); // prettier-ignore
}

// ---------------------------------------------------------------- table

const th =
  "border-b border-border bg-[#FAFBF9] px-4 py-3 text-left text-[11px] font-semibold tracking-[.04em] whitespace-nowrap text-muted-2 uppercase";
const td = "border-b border-hairline px-4 py-3 whitespace-nowrap";

function Table({
  ids,
  byId,
  onUp,
  onRemove,
}: {
  ids: string[];
  byId: Map<string, WatchCard>;
  onUp: (sid: string) => void;
  onRemove: (sid: string) => Promise<void>;
}) {
  return (
    <section className="w-full min-w-0 overflow-hidden rounded-[16px] border border-border bg-surface">
      <div className="relative w-full max-w-full overflow-x-auto" tabIndex={0} aria-label="Watchlist table">
        <table className="w-full border-collapse text-[14px]" data-testid="watchlist-table">
          <caption className="sr-only">Your watchlist</caption>
          <thead>
            <tr>{["Station", "Now", "High", "Low", "30 min", "NBM most likely", "Rain today", "Updated"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}<th scope="col" className={th}><span className="sr-only">Order and remove</span></th></tr>
          </thead>
          <tbody>
            {ids.map((sid, i) => {
              const c = byId.get(sid);
              const ch = change(c?.change_30 ?? null);
              return (
                <tr key={sid} data-testid={`watch-row-${sid}`} className={c?.stale ? "ef-stale" : ""}>
                  <th scope="row" className={`${td} text-left font-normal`}><StationLink c={c} sid={sid} /><br /><span className="text-[12px] text-muted">{c?.name ?? ""}</span></th>
                  <td className={`${td} font-display text-[19px] font-semibold`}><Temp t={c?.latest?.temp} /></td>
                  <td className={`${td} font-mono font-semibold`} style={{ color: UP }}><Temp t={c?.high_so_far?.temp} /></td>
                  <td className={`${td} font-mono font-semibold`} style={{ color: DOWN }}><Temp t={c?.low_so_far?.temp} /></td>
                  <td className={`${td} font-mono font-semibold`} style={{ color: ch.color }}>{ch.text}</td>
                  <td className={`${td} font-mono`}>{nbmText(c)}</td>
                  <td className={`${td} font-mono`}>{rainText(c)}</td>
                  <td className={`${td} text-[12.5px] text-muted-2`}><Updated c={c} /></td>
                  <td className={td}>
                    <button type="button" aria-label={`Move ${sid} up`} disabled={i === 0} onClick={() => onUp(sid)} className="min-h-8 rounded-[8px] border border-[#CFD5D1] bg-surface px-2 disabled:opacity-40">↑</button>{" "}
                    <button type="button" aria-label={`Remove ${sid}`} onClick={() => void onRemove(sid)} className="min-h-8 rounded-[8px] border border-[#CFD5D1] bg-surface px-2">✕</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  ); // prettier-ignore
}
