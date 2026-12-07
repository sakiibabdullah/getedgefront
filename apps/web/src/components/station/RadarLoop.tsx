"use client";

/**
 * v3 Phase 15 (Premium): one hour of radar around the station (owner 2026-12-07): 12 frames over
 * 60 minutes from NOAA nowCOAST, play/pause, no autoplay, and with reduced motion the loop steps
 * more slowly (it only runs when asked). All 12 frames load at once so the loop is ready within a
 * few seconds. A picture of rain, not an official measurement.
 *
 * Text alternative: each frame's alt names its time; the summary under the picture says how much
 * of the area within 25 and 50 km shows radar echoes in the frame on screen (counted from the
 * picture's pixels).
 */
import { useEffect, useRef, useState } from "react";

import { usePremiumData } from "@/lib/premium/client";
import type { RadarResponse } from "@/lib/premium/types";

import { Skeleton, UpstreamDown } from "../states";

const W = 800;
const H = 420;

function clock(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(iso)); // prettier-ignore
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** Share of the pixels within r1 and r2 px of the centre that show an echo (not transparent). */
function coverage(img: HTMLImageElement, r1: number, r2: number): [number, number] | null {
  try {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    let n1 = 0, e1 = 0, n2 = 0, e2 = 0; // prettier-ignore
    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 2) {
        const d = Math.hypot(x - W / 2, y - H / 2);
        if (d > r2) continue;
        const echo = px[(y * W + x) * 4 + 3]! > 40;
        n2++;
        if (echo) e2++;
        if (d <= r1) {
          n1++;
          if (echo) e1++;
        }
      }
    }
    return [n1 ? Math.round((100 * e1) / n1) : 0, n2 ? Math.round((100 * e2) / n2) : 0];
  } catch {
    return null;
  }
}

export function RadarLoop({ stationId, tz }: { stationId: string; tz: string }) {
  const res = usePremiumData<RadarResponse>(`/api/premium/stations/${stationId}/radar`, true, 5 * 60_000); // prettier-ignore
  if (res.status === "error" && !res.data) return <UpstreamDown what="The radar picture" />;
  if (!res.data) return <Skeleton className="h-[320px]" label="Loading radar" />;
  if (!res.data.frames.length) {
    return <p className="text-[13.5px] text-text-2">NOAA has no radar frames for the last hour right now.</p>;
  }
  return <Loop key={res.data.frames.join()} d={res.data} tz={tz} />;
} // prettier-ignore

function Loop({ d, tz }: { d: RadarResponse; tz: string }) {
  const n = d.frames.length;
  const [frame, setFrame] = useState(n - 1);
  const [play, setPlay] = useState(false);
  const [cover, setCover] = useState<[number, number] | null>(null);
  const [failed, setFailed] = useState(0);
  const reduced = usePrefersReducedMotion();
  const imgs = useRef<(HTMLImageElement | null)[]>([]);
  const r25 = 25 / d.km_per_px;
  const r50 = 50 / d.km_per_px;

  useEffect(() => {
    if (!play) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % n), reduced ? 1200 : 600);
    return () => clearInterval(t);
  }, [play, n, reduced]);

  // the summary follows the frame on screen, but not on every step of a running loop
  useEffect(() => {
    if (play) return;
    const img = imgs.current[frame];
    if (img?.complete && img.naturalWidth) setCover(coverage(img, r25, r50));
    else setCover(null);
  }, [frame, play, r25, r50]);

  const time = d.frames[frame]!;
  const label = `${clock(time, tz)}${frame === n - 1 ? " · latest" : ""}`;
  const src = (t: string) => `/api/premium/stations/${d.station_id}/radar/frame?t=${encodeURIComponent(t)}`;
  return (
    <div className="flex flex-col gap-3" data-testid="radar-loop">
      <div className="relative overflow-hidden rounded-[12px] border border-border bg-[#F3F4EF]">
        <div className="relative w-full" style={{ aspectRatio: `${W} / ${H}` }}>
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" aria-hidden>
            <rect width={W} height={H} fill="#F3F4EF" />
          </svg>
          {d.frames.map((t, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- frames come from our own route, already sized
            <img
              key={t}
              ref={(el) => { imgs.current[i] = el; }}
              src={src(t)}
              alt={i === frame ? `Radar around ${d.station_id} at ${clock(t, tz)}` : ""}
              aria-hidden={i === frame ? undefined : true}
              width={W}
              height={H}
              onLoad={() => { if (i === frame && !play) setCover(coverage(imgs.current[i]!, r25, r50)); }}
              onError={() => setFailed((f) => f + 1)}
              className="absolute inset-0 h-full w-full"
              style={{ opacity: i === frame ? 1 : 0 }}
            />
          ))}
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" aria-hidden>
            <circle cx={W / 2} cy={H / 2} r={r25} fill="none" stroke="#9AA5A1" strokeDasharray="4 4" />
            <circle cx={W / 2} cy={H / 2} r={r50} fill="none" stroke="#9AA5A1" strokeDasharray="4 4" />
            <text x={W / 2 + 4} y={H / 2 - r25 - 6} fontSize="11" fill="#56625F">25 km</text>
            <text x={W / 2 + 4} y={H / 2 - r50 - 6} fontSize="11" fill="#56625F">50 km</text>
            <rect x={W / 2 - 22} y={H / 2 - 12} width="44" height="24" rx="12" fill="#101A1C" />
            <text x={W / 2} y={H / 2 + 4} textAnchor="middle" fontFamily="JetBrains Mono" fontSize="11" fontWeight="700" fill="#FFFFFF">{d.station_id}</text>
          </svg>
        </div>
        <div className="absolute top-3 left-3 rounded-[6px] bg-white/90 px-2 py-1 font-mono text-[12px] font-semibold" data-testid="radar-time">{label}</div>
        <div className="absolute top-3 right-3 flex items-center gap-1.5 rounded-[6px] bg-white/90 px-2 py-1.5 text-[11.5px]">
          <span aria-hidden className="h-2 w-11 rounded" style={{ background: "linear-gradient(90deg,#9C9C9C,#04E9E7,#0300F4,#02FD02,#FDF802,#FD0000)" }} />
          light → heavy
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setPlay((p) => !p)} className="min-h-9 min-w-[92px] rounded-[8px] border border-[#CFD5D1] bg-surface px-3.5 text-[13px] font-medium hover:bg-[#F7F8F6]" data-testid="radar-play">
          {play ? "Pause" : "Play"}
        </button>
        <div role="group" aria-label="Radar frame" className="flex flex-1 gap-1">
          {d.frames.map((t, i) => (
            <button key={t} type="button" aria-label={`Frame ${clock(t, tz)}`} aria-pressed={i === frame}
              onClick={() => { setPlay(false); setFrame(i); }}
              className="h-[10px] flex-1 cursor-pointer rounded-[5px] border-0"
              style={{ background: i === frame ? "#0A6E69" : "#D5DBD8" }} />
          ))}
        </div>
        <span className="font-mono text-[12px] text-text-2">last 60 min</span>
      </div>
      <p className="text-[12.5px] text-text-2" aria-live="polite" data-testid="radar-summary">
        {play
          ? `Playing ${n} frames.`
          : cover
            ? `${clock(time, tz)}: radar echoes cover ${cover[0]}% of the area within 25 km of ${d.station_id} and ${cover[1]}% within 50 km.`
            : `${clock(time, tz)}.`}
        {failed ? ` ${failed} of ${n} frames did not load.` : ""}
      </p>
    </div>
  );
} // prettier-ignore
