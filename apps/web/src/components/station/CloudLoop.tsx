"use client";

/**
 * v3 Phase 16 (Premium): the GOES satellite loop around the station. 12 frames, one every 15
 * minutes (the last 2 h 45 min), from NOAA nowCOAST. Two pictures:
 *  - Infrared (day and night): recoloured like the map's clouds layer (lib/clouds.ts), blue-grey
 *    cloud over a plain land/sea background;
 *  - Visible (daytime): NOAA's picture as sent. Dark at night, so the page starts on infrared when
 *    the sun is down at the station.
 * A state and coast outline (U.S. Census, public domain) is drawn on top. Play/pause, no
 * autoplay; with reduced motion the loop steps more slowly.
 */
import { useEffect, useMemo, useRef, useState } from "react";

import { type CloudKind, cloudAmount, cloudsToAlpha } from "@/lib/clouds";
import { usePremiumData } from "@/lib/premium/client";
import type { CloudLoopResponse } from "@/lib/premium/types";

import { Skeleton, UpstreamDown } from "../states";

const W = 800;
const H = 420;
const LAND = "#ECEDE7";
const SEA = "#D9E3E8";

const clock = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(iso)); // prettier-ignore

// ---------------------------------------------------------------- outline (state lines and coast)

type Outline = {
  features: { properties: { kind: string }; geometry: { type: string; coordinates: unknown } }[];
};
let outlinePromise: Promise<Outline | null> | null = null;
const loadOutline = () => (outlinePromise ??= fetch("/map/us-outline.json").then((r) => (r.ok ? (r.json() as Promise<Outline>) : null)).catch(() => null)); // prettier-ignore

function useOutline(box: [number, number, number, number]) {
  const [o, setO] = useState<Outline | null>(null);
  useEffect(() => {
    let live = true;
    void loadOutline().then((v) => live && setO(v));
    return () => { live = false; }; // prettier-ignore
  }, []);
  return useMemo(() => {
    if (!o) return null;
    const [w, s, e, n] = box;
    const pad = 1;
    const line = (pts: number[][]) => {
      let d = "";
      let open = false;
      for (const [lon, lat] of pts as [number, number][]) {
        const inside = lon > w - pad && lon < e + pad && lat > s - pad && lat < n + pad;
        if (!inside) { open = false; continue; } // prettier-ignore
        const x = (((lon - w) / (e - w)) * W).toFixed(1);
        const y = (((n - lat) / (n - s)) * H).toFixed(1);
        d += `${open ? "L" : "M"}${x},${y}`;
        open = true;
      }
      return d;
    };
    const out = { land: "", edge: "", borders: "" };
    for (const f of o.features) {
      const k = f.properties.kind as keyof typeof out;
      const c = f.geometry.coordinates as number[][][] | number[][][][];
      const rings =
        f.geometry.type === "MultiPolygon" ? (c as number[][][][]).flat() : (c as number[][][]);
      // land polygons: closed rings with every point kept (clipping by the SVG viewBox)
      if (k === "land") {
        out.land += rings.filter((r) => r.some(([lon, lat]) => lon! > w - 3 && lon! < e + 3 && lat! > s - 3 && lat! < n + 3))
          .map((r) => r.map(([lon, lat], i) => `${i ? "L" : "M"}${(((lon! - w) / (e - w)) * W).toFixed(1)},${(((n - lat!) / (n - s)) * H).toFixed(1)}`).join("") + "Z").join(""); // prettier-ignore
      } else if (k in out) out[k] += rings.map(line).join("");
    }
    return out;
  }, [o, box]);
}

// ---------------------------------------------------------------- frames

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

type Frame = { src: string; cover: number | null } | "error";

/** Loads every frame of one kind (once: switching back reuses them); infrared is recoloured in
 * the browser (canvas → blob URL) and its cloud share within `r` px of the centre is counted.
 * Keys are "kind|time". Blob URLs are released when the loop goes away. */
function useFrames(d: CloudLoopResponse, kind: CloudKind, r: number): Record<string, Frame> {
  const [frames, setFrames] = useState<Record<string, Frame>>({});
  const started = useRef(new Set<string>());
  const urls = useRef<string[]>([]);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    const blobs = urls.current;
    return () => {
      live.current = false;
      blobs.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);
  useEffect(() => {
    const put = (key: string, f: Frame) =>
      live.current && setFrames((all) => ({ ...all, [key]: f }));
    for (const t of d.frames) {
      const key = `${kind}|${t}`;
      if (started.current.has(key)) continue;
      started.current.add(key);
      const url = `/api/premium/stations/${d.station_id}/clouds/frame?t=${encodeURIComponent(t)}&kind=${kind}`;
      const img = new Image();
      img.onerror = () => put(key, "error");
      img.onload = () => {
        if (kind === "vis") return put(key, { src: url, cover: null });
        try {
          const c = document.createElement("canvas");
          c.width = W;
          c.height = H;
          const ctx = c.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(img, 0, 0, W, H);
          const data = ctx.getImageData(0, 0, W, H);
          let n = 0, cl = 0; // prettier-ignore
          for (let y = 0; y < H; y += 2) {
            for (let x = 0; x < W; x += 2) {
              if (Math.hypot(x - W / 2, y - H / 2) > r) continue;
              const i = (y * W + x) * 4;
              n++;
              if (data.data[i + 3] && cloudAmount(data.data[i]!) > 0) cl++;
            }
          }
          cloudsToAlpha(data.data, W);
          ctx.putImageData(data, 0, 0);
          c.toBlob((b) => {
            if (!b) return put(key, "error");
            const u = URL.createObjectURL(b);
            urls.current.push(u);
            put(key, { src: u, cover: n ? Math.round((100 * cl) / n) : null });
          });
        } catch {
          put(key, "error");
        }
      };
      img.src = url;
    }
  }, [d, kind, r]);
  return frames;
}

// ---------------------------------------------------------------- the loop

export function CloudLoop({ stationId, tz }: { stationId: string; tz: string }) {
  const res = usePremiumData<CloudLoopResponse>(`/api/premium/stations/${stationId}/clouds`, true, 5 * 60_000); // prettier-ignore
  if (res.status === "error" && !res.data) return <UpstreamDown what="The satellite picture" />;
  if (!res.data) return <Skeleton className="h-[320px]" label="Loading satellite" />;
  if (!res.data.frames.length) {
    return <p className="text-[13.5px] text-text-2">NOAA has no satellite pictures for the last 3 hours right now.</p>;
  }
  return <Loop key={res.data.frames.join()} d={res.data} tz={tz} />;
} // prettier-ignore

function Loop({ d, tz }: { d: CloudLoopResponse; tz: string }) {
  const n = d.frames.length;
  const day = (d.sun[n - 1] ?? -90) >= 10;
  const [kind, setKind] = useState<CloudKind>(day ? "vis" : "ir");
  const [frame, setFrame] = useState(n - 1);
  const [play, setPlay] = useState(false);
  const reduced = usePrefersReducedMotion();
  const r50 = 50 / d.km_per_px;
  const r100 = 100 / d.km_per_px;
  const frames = useFrames(d, kind, r50);
  const outline = useOutline(d.bbox);

  useEffect(() => {
    if (!play) return;
    const t = setInterval(() => setFrame((f) => (f + 1) % n), reduced ? 1200 : 600);
    return () => clearInterval(t);
  }, [play, n, reduced]);

  const time = d.frames[frame]!;
  const of = (t: string) => frames[`${kind}|${t}`];
  const cur = of(time);
  const failed = d.frames.filter((t) => of(t) === "error").length;
  const loaded = d.frames.filter((t) => of(t) && of(t) !== "error").length;
  const night = kind === "vis" && (d.sun[frame] ?? 0) < 0;
  const ink = kind === "vis" ? "#FFFFFF" : "#56625F";
  return (
    <div className="flex flex-col gap-3" data-testid="cloud-loop" data-kind={kind}>
      <div role="group" aria-label="Satellite picture" className="flex gap-1 self-start rounded-[10px] bg-[#EEF0EC] p-1" data-testid="cloud-kind">
        {(["ir", "vis"] as const).map((k) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} aria-label={k === "ir" ? "Infrared (day and night)" : "Visible (daytime)"}
            className={`min-h-9 rounded-[8px] px-3.5 text-[13px] font-medium whitespace-nowrap ${kind === k ? "bg-surface shadow-sm" : "text-text-2"}`}>
            {k === "ir" ? "Infrared" : "Visible"}<span className="hidden sm:inline">{k === "ir" ? " (day and night)" : " (daytime)"}</span>
          </button>
        ))}
      </div>
      <div className="relative overflow-hidden rounded-[12px] border border-border" style={{ background: kind === "vis" ? "#1A1D1A" : SEA }}>
        <div className="relative w-full" style={{ aspectRatio: `${W} / ${H}` }}>
          {kind === "ir" && outline ? (
            <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" aria-hidden>
              <path d={outline.land} fill={LAND} fillRule="evenodd" />
            </svg>
          ) : null}
          {d.frames.map((t, i) => {
            const f = of(t);
            if (!f || f === "error") return null;
            return (
              // eslint-disable-next-line @next/next/no-img-element -- frames come from our own route, already sized
              <img key={`${kind}-${t}`} src={f.src} width={W} height={H}
                alt={i === frame ? `${kind === "ir" ? "Infrared" : "Visible"} satellite picture around ${d.station_id} at ${clock(t, tz)}` : ""}
                aria-hidden={i === frame ? undefined : true}
                className="absolute inset-0 h-full w-full" style={{ opacity: i === frame ? 1 : 0 }} />
            );
          })}
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" aria-hidden>
            {outline ? (
              <>
                <path d={outline.borders} fill="none" stroke={ink} strokeOpacity={kind === "vis" ? 0.45 : 0.6} strokeWidth="0.8" />
                <path d={outline.edge} fill="none" stroke={ink} strokeOpacity={kind === "vis" ? 0.6 : 0.8} strokeWidth="1" />
              </>
            ) : null}
            <circle cx={W / 2} cy={H / 2} r={r50} fill="none" stroke={ink} strokeOpacity="0.8" strokeDasharray="4 4" />
            <circle cx={W / 2} cy={H / 2} r={r100} fill="none" stroke={ink} strokeOpacity="0.8" strokeDasharray="4 4" />
            <text x={W / 2 + 4} y={H / 2 - r50 - 6} fontSize="11" fill={ink}>50 km</text>
            <text x={W / 2 + 4} y={H / 2 - r100 - 6} fontSize="11" fill={ink}>100 km</text>
            <rect x={W / 2 - 22} y={H / 2 - 12} width="44" height="24" rx="12" fill="#101A1C" stroke="#FFFFFF" strokeWidth="1" />
            <text x={W / 2} y={H / 2 + 4} textAnchor="middle" className="font-mono" fontSize="11" fontWeight="700" fill="#FFFFFF">{d.station_id}</text>
          </svg>
          {!cur ? <div className="absolute inset-0 flex items-center justify-center text-[13px] text-text-2" style={{ color: kind === "vis" ? "#D5DBD8" : undefined }}>Loading picture…</div> : null}
        </div>
        <div className="absolute top-3 left-3 rounded-[6px] bg-white/90 px-2 py-1 font-mono text-[12px] font-semibold" data-testid="cloud-time">
          {clock(time, tz)}{frame === n - 1 ? " · latest" : ""}
        </div>
        <div className="absolute top-3 right-3 hidden items-center gap-1.5 rounded-[6px] bg-white/90 px-2 py-1.5 text-[11.5px] sm:flex">
          <Key kind={kind} />
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-[12px] text-text-2 sm:hidden"><Key kind={kind} /></div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => setPlay((p) => !p)} className="min-h-9 min-w-[92px] rounded-[8px] border border-[#CFD5D1] bg-surface px-3.5 text-[13px] font-medium hover:bg-[#F7F8F6]" data-testid="cloud-play">
          {play ? "Pause" : "Play"}
        </button>
        <div role="group" aria-label="Satellite frame" className="flex flex-1 gap-1">
          {d.frames.map((t, i) => (
            <button key={t} type="button" aria-label={`Frame ${clock(t, tz)}`} aria-pressed={i === frame}
              onClick={() => { setPlay(false); setFrame(i); }}
              className="h-[10px] flex-1 cursor-pointer rounded-[5px] border-0"
              style={{ background: i === frame ? "#0A6E69" : "#D5DBD8" }} />
          ))}
        </div>
        <span className="font-mono text-[12px] whitespace-nowrap text-text-2">last 3 h</span>
      </div>
      <p className="text-[12.5px] text-text-2" aria-live="polite" data-testid="cloud-summary">
        {play
          ? `Playing ${n} frames, 15 minutes apart.`
          : night
            ? `${clock(time, tz)}: the sun is down at ${d.station_id}, so the visible picture is dark. Infrared works at night.`
            : kind === "ir" && cur && cur !== "error" && cur.cover !== null
              ? `${clock(time, tz)}: infrared shows cloud over ${cur.cover}% of the area within 50 km of ${d.station_id}. Low cloud and fog can be as warm as the ground and may not show; the visible picture shows them by day.`
              : `${clock(time, tz)}.`}
        {failed ? ` ${failed} of ${n} frames did not load.` : loaded < n ? ` Loading ${n - loaded} more frames.` : ""}
      </p>
    </div>
  );
} // prettier-ignore

function Key({ kind }: { kind: CloudKind }) {
  return kind === "ir" ? (
    <><span aria-hidden className="h-2 w-11 rounded" style={{ background: "linear-gradient(90deg,rgba(95,122,138,.1),rgba(95,122,138,.72))" }} />thin → thick, high cloud</>
  ) : <>white = cloud, fog or snow</>;
} // prettier-ignore
